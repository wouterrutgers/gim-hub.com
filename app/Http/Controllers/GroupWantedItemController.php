<?php

namespace App\Http\Controllers;

use App\Models\Group;
use App\Models\GroupWantedCategory;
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

    protected const array PLACEMENT_KEYS = ['category_id', 'before_item_id', 'expected_category_id', 'expected_priority'];

    protected const array ID_RULES = [['integer', 'strict'], ['min', 1]];

    protected const array CATEGORY_NAME_RULES = ['string', ['max', 40]];

    public function index(): JsonResponse
    {
        $group = request()->attributes->get('group');

        return DB::transaction(fn (): JsonResponse => response()->json($this->snapshot($group)));
    }

    public function update(): JsonResponse|Response
    {
        $goal = request()->validate([
            'item_id' => ['required', ['integer', 'strict'], ['min', 1]],
            'target_quantity' => ['required', ...static::QUANTITY_RULES],
            'expected_quantity' => ['present', 'nullable', ...static::QUANTITY_RULES],
            'exact_item_id' => [['boolean', 'strict']],
            'placement' => ['sometimes', ['array', ...static::PLACEMENT_KEYS, 'new_category'], ['required_array_keys', ...static::PLACEMENT_KEYS]],
            'placement.category_id' => ['nullable', ...static::ID_RULES],
            'placement.before_item_id' => ['nullable', ...static::ID_RULES],
            'placement.expected_category_id' => ['nullable', ...static::ID_RULES],
            'placement.expected_priority' => ['nullable', ...static::ID_RULES],
            'placement.new_category' => ['sometimes', ['array', 'name', 'parent_id'], ['required_array_keys', 'name', 'parent_id']],
            'placement.new_category.name' => ['required_with:placement.new_category', ...static::CATEGORY_NAME_RULES],
            'placement.new_category.parent_id' => ['nullable', ...static::ID_RULES],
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

    public function createCategory(): JsonResponse
    {
        $validated = request()->validate([
            'name' => ['required', ...static::CATEGORY_NAME_RULES],
            'parent_id' => ['present', 'nullable', ...static::ID_RULES],
        ]);
        $groupId = request()->attributes->get('group')->id;

        return DB::transaction(function () use ($groupId, $validated): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);

            if ($error = $this->categoryError($group, $validated['name'], $validated['parent_id'])) {
                return $this->categoryConflict($group, $error);
            }

            $category = $this->addCategory($group, $validated['name'], $validated['parent_id']);

            return response()->json([...$this->snapshot($group), 'category_id' => $category->id]);
        }, attempts: 3);
    }

    public function updateCategory(): JsonResponse
    {
        $validated = request()->validate([
            'name' => ['required', ...static::CATEGORY_NAME_RULES],
            'parent_id' => ['present', 'nullable', ...static::ID_RULES],
            'expected_name' => ['required', ...static::CATEGORY_NAME_RULES],
            'expected_parent_id' => ['present', 'nullable', ...static::ID_RULES],
        ]);
        $groupId = request()->attributes->get('group')->id;
        $categoryId = (int) request()->route('category');

        return DB::transaction(function () use ($groupId, $categoryId, $validated): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $category = $group->wantedCategories()->find($categoryId);

            if (! $category || $category->name !== $validated['expected_name']
                || $category->parent_id !== $validated['expected_parent_id']) {
                return $this->categoryConflict($group, 'This group has changed. Review your changes and try again.');
            }

            if ($error = $this->categoryError($group, $validated['name'], $validated['parent_id'], $category)) {
                return $this->categoryConflict($group, $error);
            }

            if ($category->parent_id !== $validated['parent_id']) {
                $category->position = $this->nextCategoryPosition($group, $validated['parent_id']);
            }

            $category->name = $validated['name'];
            $category->parent_id = $validated['parent_id'];
            $category->save();

            return response()->json([...$this->snapshot($group), 'category_id' => $category->id]);
        }, attempts: 3);
    }

    public function destroyCategory(): JsonResponse
    {
        $groupId = request()->attributes->get('group')->id;
        $categoryId = (int) request()->route('category');

        return DB::transaction(function () use ($groupId, $categoryId): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $category = $group->wantedCategories()->find($categoryId);

            if (! $category || $group->wantedItems()->where('category_id', $categoryId)->exists()
                || $group->wantedCategories()->where('parent_id', $categoryId)->exists()) {
                return $this->categoryConflict($group, 'Only empty groups can be removed.');
            }

            $category->delete();

            return response()->json($this->snapshot($group));
        }, attempts: 3);
    }

    public function reorder(): JsonResponse
    {
        $validated = request()->validate([
            'category_id' => ['sometimes', 'nullable', ...static::ID_RULES],
            'parent_id' => ['sometimes', 'nullable', ...static::ID_RULES],
            'order' => ['required', 'array', 'list', ['min', 2]],
            'order.*' => ['required', ...static::ID_RULES, ['distinct', 'strict']],
            'expected_order' => ['required', 'array', 'list'],
            'expected_order.*' => ['required', ...static::ID_RULES, ['distinct', 'strict']],
        ]);
        $groupId = request()->attributes->get('group')->id;

        return DB::transaction(function () use ($groupId, $validated): JsonResponse {
            $group = Group::query()->lockForUpdate()->findOrFail($groupId);
            $reorderItems = array_key_exists('category_id', $validated);
            $categoryId = $validated['category_id'] ?? null;
            $positionColumn = $reorderItems ? 'priority' : 'position';
            $idColumn = $reorderItems ? 'item_id' : 'id';
            $entries = $reorderItems
                ? $group->wantedItems()->where('category_id', $categoryId)->orderBy('priority')->orderBy('id')->get()
                : $group->wantedCategories()->where('parent_id', $validated['parent_id'] ?? null)->orderBy('position')->orderBy('id')->get();
            $currentOrder = $entries->pluck($idColumn)->all();
            $order = $validated['order'];
            $entries = $entries->keyBy($idColumn);

            if ($currentOrder !== $validated['expected_order']
                || $entries->count() !== count($order)
                || collect($order)->contains(fn (int $entry): bool => ! $entries->has($entry))) {
                return $this->categoryConflict($group, 'The list changed. Review the order and try again.');
            }

            foreach ($order as $index => $entry) {
                $item = $entries->get($entry);
                $item->setAttribute($positionColumn, $index + 1);
                $item->save();
            }

            return response()->json($this->snapshot($group));
        }, attempts: 3);
    }

    protected function categoryError(Group $group, string $name, ?int $parentId, ?GroupWantedCategory $category = null): ?string
    {
        $categories = $group->wantedCategories()->get()->keyBy('id');

        for ($ancestorId = $parentId; $ancestorId !== null; $ancestorId = $ancestor->parent_id) {
            $ancestor = $categories->get($ancestorId);

            if (! $ancestor) {
                return 'Choose an existing parent group.';
            }

            if ($ancestorId === $category?->id) {
                return 'A group cannot be moved into itself or one of its subgroups.';
            }
        }

        if ($categories->contains(fn (GroupWantedCategory $other): bool => $other->id !== $category?->id
            && $other->parent_id === $parentId && mb_strtolower($other->name) === mb_strtolower($name))) {
            return 'A group with this name already exists here.';
        }

        return null;
    }

    protected function nextCategoryPosition(Group $group, ?int $parentId): int
    {
        return $group->wantedCategories()->where('parent_id', $parentId)->max('position') + 1;
    }

    protected function addCategory(Group $group, string $name, ?int $parentId): GroupWantedCategory
    {
        return $group->wantedCategories()->create([
            'name' => $name,
            'parent_id' => $parentId,
            'position' => $this->nextCategoryPosition($group, $parentId),
        ]);
    }

    protected function categoryConflict(Group $group, string $error): JsonResponse
    {
        return response()->json([...$this->snapshot($group), 'error' => $error], Response::HTTP_CONFLICT);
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
     * @param  array{category_id: ?int, before_item_id: ?int, expected_category_id: ?int, expected_priority: ?int, new_category?: array{name: string, parent_id: ?int}}|null  $placement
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
                return $this->goalConflict($group, $itemId, $currentQuantity);
            }

            if (is_null($quantity)) {
                $group->wantedItems()->where('item_id', '=', $itemId)->delete();

                return response()->noContent();
            }

            $goal->group_id = $groupId;
            $goal->item_id = $itemId;
            $goal->target_quantity = $quantity;

            if ($placement !== null) {
                if ($goal->category_id !== $placement['expected_category_id']
                    || $goal->priority !== $placement['expected_priority']) {
                    return $this->goalConflict($group, $itemId, $currentQuantity, 'A teammate changed the order. Choose a group and position again.');
                }

                $categoryId = $placement['category_id'];
                $beforeItemId = $placement['before_item_id'];

                if (isset($placement['new_category'])) {
                    $new = $placement['new_category'];
                    $error = $categoryId !== null || $beforeItemId !== null
                        ? 'Choose a group and position again.'
                        : $this->categoryError($group, $new['name'], $new['parent_id']);

                    if ($error) {
                        return $this->goalConflict($group, $itemId, $currentQuantity, $error);
                    }

                    $categoryId = $this->addCategory($group, $new['name'], $new['parent_id'])->id;
                }

                if (! $this->placeGoal($group, $goal, $categoryId, $beforeItemId)) {
                    return $this->goalConflict($group, $itemId, $currentQuantity, 'A teammate changed the order. Choose a group and position again.');
                }
            } else {
                if (! $goal->exists) {
                    $goal->priority = $group->wantedItems()->whereNull('category_id')->max('priority') + 1;
                }

                $goal->save();
            }

            return response()->json([...$this->goalData($goal), ...$this->snapshot($group)]);
        }, attempts: 3);
    }

    protected function goalConflict(Group $group, int $itemId, ?int $quantity, ?string $error = null): JsonResponse
    {
        return response()->json([
            'item_id' => $itemId,
            'target_quantity' => $quantity,
            ...$this->snapshot($group),
            ...($error === null ? [] : ['error' => $error]),
        ], Response::HTTP_CONFLICT);
    }

    protected function placeGoal(Group $group, GroupWantedItem $goal, ?int $categoryId, ?int $beforeItemId): bool
    {
        if ($categoryId !== null && ! $group->wantedCategories()->whereKey($categoryId)->exists()) {
            return false;
        }

        $destination = $group->wantedItems()->where('category_id', $categoryId)->where('item_id', '!=', $goal->item_id)
            ->orderBy('priority')->orderBy('id')->get();
        $position = $beforeItemId === null ? $destination->count() : $destination->search(
            fn (GroupWantedItem $item): bool => $item->item_id === $beforeItemId,
        );

        if ($position === false) {
            return false;
        }

        $goal->category_id = $categoryId;
        $destination->splice($position, 0, [$goal]);

        foreach ($destination as $index => $item) {
            $item->priority = $index + 1;
            $item->save();
        }

        return true;
    }

    protected function snapshot(Group $group): array
    {
        return [
            'goals' => $this->goals($group)->map($this->goalData(...)),
            'categories' => $group->wantedCategories()->orderBy('position')->orderBy('id')->get(['id', 'name', 'parent_id', 'position']),
        ];
    }

    /** @return Collection<int, GroupWantedItem> */
    protected function goals(Group $group): Collection
    {
        return $group->wantedItems()->orderBy('priority')->orderBy('id')->get();
    }

    /** @return array{item_id: int, target_quantity: int, category_id?: int, priority?: int} */
    protected function goalData(GroupWantedItem $goal): array
    {
        return [
            'item_id' => $goal->item_id,
            'target_quantity' => $goal->target_quantity,
            ...($goal->category_id === null ? [] : ['category_id' => $goal->category_id]),
            ...($goal->priority === null ? [] : ['priority' => $goal->priority]),
        ];
    }
}
