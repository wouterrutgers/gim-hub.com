<?php

namespace App\Domain;

use App\Models\Group;
use App\Models\Member;
use App\Models\StorageChange;
use Carbon\CarbonImmutable;

class MemberUpdates
{
    public static function apply(Member $member, array $data): void
    {
        $receivedAt = CarbonImmutable::now('UTC');
        $member->update(['last_online_at' => $receivedAt->toDateTimeString()]);

        if (isset($data['shared_bank'])) {
            static::recordSharedStorage($member, $data['shared_bank']);
        }

        static::properties($member, $data);

        if (! empty($data['collection_log_updates'])) {
            CollectionLogUpdates::apply($member, $data['collection_log_updates']);
        }

        ActivityUpdates::apply($member, $data['activity_updates'] ?? [], $receivedAt);
    }

    protected static function recordSharedStorage(Member $member, array $items): void
    {
        Group::whereKey($member->group_id)->lockForUpdate()->firstOrFail();

        $sharedMember = Member::firstOrCreate([
            'group_id' => $member->group_id,
            'name' => Member::SHARED_MEMBER,
        ]);
        $snapshot = $sharedMember->properties()->firstOrNew(['key' => 'bank']);
        $previousItems = $snapshot->value;

        if ($items === $previousItems) {
            return;
        }

        if (! is_null($previousItems)) {
            $before = static::storageQuantities($previousItems);
            $after = static::storageQuantities($items);
            $changes = [];

            foreach (array_keys($before + $after) as $itemId) {
                $quantity = ($after[$itemId] ?? 0) - ($before[$itemId] ?? 0);

                if ($quantity !== 0) {
                    $changes[] = ['item_id' => $itemId, 'quantity' => $quantity];
                }
            }

            if ($changes !== []) {
                StorageChange::create([
                    'group_id' => $member->group_id,
                    'synced_by' => $member->name,
                    'changes' => $changes,
                ]);
            }
        }

        $snapshot->value = $items;
        $snapshot->save();
    }

    protected static function storageQuantities(array $items): array
    {
        $quantities = [];

        for ($index = 0; $index < count($items) - 1; $index += 2) {
            $itemId = $items[$index];
            $quantity = $items[$index + 1];

            if ($itemId > 0 && $quantity > 0) {
                $quantities[$itemId] = ($quantities[$itemId] ?? 0) + $quantity;
            }
        }

        return $quantities;
    }

    protected static function properties(Member $member, array $data): void
    {
        $properties = Member::PROPERTY_KEYS
                |> array_flip(...)
                |> (fn ($x) => array_intersect_key($data, $x))
                |> (fn ($x) => array_filter($x, fn (mixed $value): bool => ! is_null($value)));
        $keys = array_keys($properties);

        foreach (Member::PARTIAL_PROPERTY_KEYS as $key => $partialKey) {
            if (! isset($data[$partialKey]) || isset($properties[$key])) {
                continue;
            }

            $keys[] = $key;
        }

        if ($keys === []) {
            return;
        }

        $current = $member->properties()->whereIn('key', $keys)->get(['id', 'key', 'value'])->keyBy('key')->all();

        foreach (['stash_units', 'cargo_holds'] as $key) {
            if (! isset($properties[$key])) {
                continue;
            }

            $units = array_column($current[$key]->value ?? [], null, 'id');

            foreach ($properties[$key] as $unit) {
                $units[$unit['id']] = $unit;
            }

            $properties[$key] = array_values($units);
        }

        if (isset($properties['collection_log_stats'])) {
            $stats = array_column($current['collection_log_stats']->value ?? [], 'value', 'key');

            foreach ($properties['collection_log_stats'] as $stat) {
                $key = $stat['key'];
                $value = (int) $stat['value'];

                if (isset($stats[$key])) {
                    $value = str_contains($key, '|personal best')
                        ? min($stats[$key], $value)
                        : max($stats[$key], $value);
                }

                $stats[$key] = $value;
            }

            $properties['collection_log_stats'] = [];

            foreach ($stats as $key => $value) {
                $properties['collection_log_stats'][] = ['key' => $key, 'value' => $value];
            }
        }

        foreach (Member::PARTIAL_PROPERTY_KEYS as $key => $partialKey) {
            if (! isset($data[$partialKey]) || isset($properties[$key])) {
                continue;
            }

            $properties[$key] = static::applyPartial($current[$key]->value ?? [], $data[$partialKey]);
        }

        $rows = [];

        foreach ($properties as $key => $value) {
            if (array_key_exists($key, $current) && static::samePropertyValue($current[$key]->value, $value)) {
                continue;
            }

            $rows[] = ['id' => $current[$key]->id ?? null, 'key' => $key, 'value' => json_encode($value, JSON_THROW_ON_ERROR)];
        }

        if ($rows !== []) {
            $member->properties()->upsert($rows, ['member_id', 'key'], ['value', 'updated_at']);
        }
    }

    protected static function applyPartial(array $items, array $partial): array
    {
        $quantities = [];

        for ($index = 0; $index < count($partial) - 1; $index += 2) {
            $quantities[$partial[$index]] = $partial[$index + 1];
        }

        for ($index = 0; $index < count($items) - 1; $index += 2) {
            $identifier = $items[$index];
            $items[$index + 1] = max(0, $items[$index + 1] + ($quantities[$identifier] ?? 0));
            unset($quantities[$identifier]);
        }

        foreach ($quantities as $identifier => $quantity) {
            $items[] = $identifier;
            $items[] = max(0, $quantity);
        }

        return $items;
    }

    protected static function samePropertyValue(mixed $current, mixed $value): bool
    {
        if ($current === $value) {
            return true;
        }

        if (! is_array($current) || ! is_array($value) || count($current) !== count($value)) {
            return false;
        }

        return array_all($current, fn ($item, $key) => array_key_exists($key, $value) && static::samePropertyValue($item, $value[$key]));
    }
}
