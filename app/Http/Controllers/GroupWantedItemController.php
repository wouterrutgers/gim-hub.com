<?php

namespace App\Http\Controllers;

use App\Models\Group;
use App\Models\GroupWantedItem;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\ValidationException;

class GroupWantedItemController extends Controller
{
    protected const array QUANTITY_RULES = [['integer', 'strict'], ['between', 1, 2_147_483_647]];

    protected const array PLACEMENT_KEYS = ['category', 'before_item_id', 'expected_category', 'expected_priority'];

    protected const array CATEGORY_NAME_RULES = ['string', ['max', 40]];

    public function index(): JsonResponse
    {
        $group = request()->attributes->get('group');

        return response()->json($this->goals($group)->map($this->goalData(...)));
    }

    public function update(): JsonResponse|Response
    {
        $goal = request()->validate([
            'item_id' => ['required', ['integer', 'strict'], ['min', 1]],
            'target_quantity' => ['required', ...static::QUANTITY_RULES],
            'expected_quantity' => ['present', 'nullable', ...static::QUANTITY_RULES],
            'exact_item_id' => [['boolean', 'strict']],
            'placement' => ['sometimes', ['array', ...static::PLACEMENT_KEYS], ['required_array_keys', ...static::PLACEMENT_KEYS]],
            'placement.category' => ['nullable', ...static::CATEGORY_NAME_RULES],
            'placement.before_item_id' => ['nullable', ['integer', 'strict'], ['min', 1]],
            'placement.expected_category' => ['nullable', ...static::CATEGORY_NAME_RULES],
            'placement.expected_priority' => ['nullable', ['integer', 'strict'], ['min', 1]],
        ]);

        $catalogue = File::json(resource_path('assets/data/item_data.json'), JSON_THROW_ON_ERROR);
        $wantedItemData = File::json(resource_path('game/wanted-items.json'), JSON_THROW_ON_ERROR);

        if (! isset($catalogue[$goal['item_id']])
            || ($catalogue[$goal['item_id']]['lastManStanding'] ?? false)
            || isset($wantedItemData['seasonal'][$goal['item_id']])
            || in_array($goal['item_id'], $wantedItemData['unavailable'])) {
            throw ValidationException::withMessages(['item_id' => 'Choose an item from the catalogue.']);
        }

        return $this->change(
            $goal['item_id'],
            $goal['target_quantity'],
            $goal['expected_quantity'],
            $wantedItemData['equivalents'],
            ($goal['exact_item_id'] ?? false) && ! is_null($goal['expected_quantity']),
            $goal['placement'] ?? null,
        );
    }

    public function renameCategory(): JsonResponse
    {
        $validated = request()->validate([
            'category' => ['required', ...static::CATEGORY_NAME_RULES],
            'name' => ['required', ...static::CATEGORY_NAME_RULES],
        ]);
        $groupId = request()->attributes->get('group')->id;

        return DB::transaction(function () use ($groupId, $validated): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $goals = $this->goals($group);
            $category = $validated['category'];
            $name = $validated['name'];
            $categoryGoals = $goals->whereStrict('category', $category);
            $nameKey = mb_strtolower($name);

            if ($categoryGoals->isEmpty()) {
                return response()->json([
                    'error' => 'This group has changed. Choose a group and try again.',
                    'goals' => $goals->map($this->goalData(...)),
                ], Response::HTTP_CONFLICT);
            }

            if ($goals->contains(fn (GroupWantedItem $goal): bool => $goal->category !== null
                && $goal->category !== $category && mb_strtolower($goal->category) === $nameKey)) {
                return response()->json([
                    'error' => 'A group with this name already exists.',
                    'goals' => $goals->map($this->goalData(...)),
                ], Response::HTTP_CONFLICT);
            }

            $group->wantedItems()->whereKey($categoryGoals->modelKeys())->update(['category' => $name]);

            return response()->json(['goals' => $this->goals($group)->map($this->goalData(...))]);
        }, attempts: 3);
    }

    public function reorder(): JsonResponse
    {
        $category = request()->validate(['category' => ['sometimes', 'required', ...static::CATEGORY_NAME_RULES]])['category'] ?? null;
        $entryRules = $category === null ? static::CATEGORY_NAME_RULES : [['integer', 'strict'], ['min', 1]];
        $validated = request()->validate([
            'order' => ['required', 'array', 'list', ['min', 2]],
            'order.*' => ['required', ...$entryRules, ['distinct', 'strict']],
            'expected_order' => ['present', 'array', 'list'],
            'expected_order.*' => ['required', ...$entryRules, ['distinct', 'strict']],
        ]);
        $groupId = request()->attributes->get('group')->id;

        return DB::transaction(function () use ($groupId, $category, $validated): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $goals = $this->goals($group);
            $entries = $category === null
                ? $goals->whereNotNull('category')->groupBy('category')
                : $goals->whereStrict('category', $category)->groupBy('item_id');
            $positionColumn = $category === null ? 'category_position' : 'priority';
            $currentOrder = $entries->map(fn (Collection $items): GroupWantedItem => $items->first())
                ->whereNotNull($positionColumn)
                ->sortBy($positionColumn)
                ->pluck($category === null ? 'category' : 'item_id')
                ->values()
                ->all();
            $order = $validated['order'];

            if ($currentOrder !== $validated['expected_order']
                || $entries->count() !== count($order)
                || collect($order)->contains(fn (int|string $entry): bool => ! $entries->has($entry))) {
                return response()->json([
                    'error' => 'The list changed. Review the order and try again.',
                    'goals' => $goals->map($this->goalData(...)),
                ], Response::HTTP_CONFLICT);
            }

            foreach ($order as $index => $entry) {
                $items = $entries->get($entry);
                $position = $index + 1;

                if ($items->first()->getAttribute($positionColumn) !== $position) {
                    $group->wantedItems()->whereKey($items->modelKeys())->update([$positionColumn => $position]);
                }
            }

            return response()->json(['goals' => $this->goals($group)->map($this->goalData(...))]);
        }, attempts: 3);
    }

    public function destroy(): JsonResponse|Response
    {
        $validated = request()->validate([
            'expected_quantity' => ['present', 'nullable', ...static::QUANTITY_RULES],
            'exact_item_id' => [['boolean', 'strict']],
        ]);
        $wantedItemData = File::json(resource_path('game/wanted-items.json'), JSON_THROW_ON_ERROR);

        return $this->change(
            (int) request()->route('item'),
            null,
            $validated['expected_quantity'],
            $wantedItemData['equivalents'],
            $validated['exact_item_id'] ?? false,
        );
    }

    /** @param array<int, list<int>> $equivalents */
    protected function canonicalItemId(int $itemId, array $equivalents): int
    {
        foreach ($equivalents as $canonicalItemId => $variants) {
            if (in_array($itemId, $variants)) {
                return $canonicalItemId;
            }
        }

        return $itemId;
    }

    /**
     * @param  array<int, list<int>>  $equivalents
     * @param  array{category: ?string, before_item_id: ?int, expected_category: ?string, expected_priority: ?int}|null  $placement
     */
    protected function change(int $requestedId, ?int $quantity, ?int $expectedQuantity, array $equivalents, bool $exact, ?array $placement = null): JsonResponse|Response
    {
        $groupId = request()->attributes->get('group')->id;
        $canonicalId = $exact ? $requestedId : $this->canonicalItemId($requestedId, $equivalents);
        $candidateIds = $exact ? [$requestedId] : [$canonicalId, ...($equivalents[$canonicalId] ?? [])];

        return DB::transaction(function () use ($groupId, $requestedId, $canonicalId, $candidateIds, $quantity, $expectedQuantity, $placement): JsonResponse|Response {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $candidates = $group->wantedItems()->whereIn('item_id', $candidateIds)->orderBy('item_id')->get()->keyBy('item_id');
            $itemId = match (true) {
                $candidates->has($requestedId) => $requestedId,
                $candidates->has($canonicalId) => $canonicalId,
                default => $candidates->keys()->first() ?? $canonicalId,
            };
            $goal = $candidates->get($itemId) ?? new GroupWantedItem;
            $currentQuantity = $goal->target_quantity;

            if ($currentQuantity !== $expectedQuantity && $currentQuantity !== $quantity) {
                return response()->json(
                    $currentQuantity === null ? ['item_id' => $itemId, 'target_quantity' => null] : $this->goalData($goal),
                    Response::HTTP_CONFLICT,
                );
            }

            if (is_null($quantity)) {
                $group->wantedItems()->where('item_id', '=', $itemId)->delete();

                return response()->noContent();
            }

            $goal->group_id = $groupId;
            $goal->item_id = $itemId;
            $goal->target_quantity = $quantity;

            if ($placement === null) {
                $goal->save();

                return response()->json($this->goalData($goal));
            }

            if ($goal->category !== $placement['expected_category']
                || $goal->priority !== $placement['expected_priority']
                || ! $this->placeGoal($group, $goal, $placement['category'], $placement['before_item_id'])) {
                return response()->json([
                    'item_id' => $itemId,
                    'target_quantity' => $currentQuantity,
                    'goals' => $this->goals($group)->map($this->goalData(...)),
                ], Response::HTTP_CONFLICT);
            }

            return response()->json([
                ...$this->goalData($goal),
                'goals' => $this->goals($group)->map($this->goalData(...)),
            ]);
        }, attempts: 3);
    }

    protected function placeGoal(Group $group, GroupWantedItem $goal, ?string $category, ?int $beforeItemId): bool
    {
        if ($category === null) {
            $goal->category = null;
            $goal->category_position = null;
            $goal->priority = null;
            $goal->save();

            return true;
        }

        $categoryKey = mb_strtolower($category);
        $destination = $this->goals($group)->filter(
            fn (GroupWantedItem $item): bool => $item->item_id !== $goal->item_id
                && $item->category !== null
                && mb_strtolower($item->category) === $categoryKey,
        )->values();
        $position = $beforeItemId === null ? $destination->count() : $destination->search(
            fn (GroupWantedItem $item): bool => $item->item_id === $beforeItemId,
        );

        if ($position === false) {
            return false;
        }

        $goal->category_position = $destination->first()->category_position
            ?? ($goal->category === $category ? $goal->category_position : null);
        $goal->category = $destination->first()->category ?? $category;
        $destination->splice($position, 0, [$goal]);

        foreach ($destination as $index => $item) {
            $item->priority = $index + 1;
            $item->save();
        }

        return true;
    }

    /** @return Collection<int, GroupWantedItem> */
    protected function goals(Group $group): Collection
    {
        return $group->wantedItems()->orderBy('priority')->orderBy('id')->get();
    }

    /** @return array{item_id: int, target_quantity: int, category?: string, category_position?: int, priority?: int} */
    protected function goalData(GroupWantedItem $goal): array
    {
        return [
            'item_id' => $goal->item_id,
            'target_quantity' => $goal->target_quantity,
            ...($goal->category === null ? [] : ['category' => $goal->category, 'priority' => $goal->priority]),
            ...($goal->category_position === null ? [] : ['category_position' => $goal->category_position]),
        ];
    }
}
