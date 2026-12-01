<?php

namespace App\Domain;

use App\Models\Member;
use App\Models\MemberActivityDay;
use App\Models\MemberLootDrop;
use Carbon\CarbonImmutable;

class MemberActivityStats
{
    public static function record(Member $member, CarbonImmutable $receivedAt, array $loot): void
    {
        if ($member->name === Member::SHARED_MEMBER) {
            return;
        }

        $today = $receivedAt->toDateString();
        $lootValueChanges = [$today => null, ...static::storeDrops($member, $loot)];

        foreach ($lootValueChanges as $day => $valueChange) {
            $stats = MemberActivityDay::firstOrNew(['member_id' => $member->id, 'day' => $day]);

            if ($day === $today) {
                $stats->was_active = true;
            }

            if ($valueChange !== null) {
                $stats->loot_value = ($stats->loot_value ?? 0) + $valueChange;
                $stats->best_drop = MemberLootDrop::where('member_id', '=', $member->id)->where('day', '=', $day)
                    ->where('value', '>', 0)->orderByDesc('value')->orderByDesc('occurred_at')->orderByDesc('id')
                    ->first(['item_id', 'quantity', 'value', 'source', 'occurred_at'])?->toArray();
            }

            if ($stats->isDirty()) {
                $stats->save();
            }
        }
    }

    protected static function storeDrops(Member $member, array $loot): array
    {
        if ($loot === []) {
            return [];
        }

        $storedDrops = MemberLootDrop::where('member_id', '=', $member->id)->whereIn('source_id', array_keys($loot))
            ->get(['id', 'source_id', 'revision', 'day', 'value'])->keyBy('source_id');
        $rows = [];
        $valueChanges = [];

        foreach ($loot as $sourceId => $update) {
            $storedDrop = $storedDrops->get($sourceId);

            if ($storedDrop && $storedDrop->revision >= $update['revision']) {
                continue;
            }

            $day = CarbonImmutable::createFromTimestampMs($update['occurred_at'], 'UTC')->toDateString();
            $data = $update['data'];

            if ($storedDrop) {
                $valueChanges[$storedDrop->day] = ($valueChanges[$storedDrop->day] ?? 0) - $storedDrop->value;
            }

            $valueChanges[$day] = ($valueChanges[$day] ?? 0) + $data['value'];
            $rows[] = [
                'id' => $storedDrop?->id,
                'member_id' => $member->id,
                'source_id' => $sourceId,
                'revision' => $update['revision'],
                'day' => $day,
                'occurred_at' => $update['occurred_at'],
                'item_id' => $data['item_id'],
                'quantity' => $data['quantity'],
                'value' => $data['value'],
                'source' => $data['source'],
            ];
        }

        MemberLootDrop::upsert($rows, ['member_id', 'source_id'], ['revision', 'day', 'occurred_at', 'item_id', 'quantity', 'value', 'source']);

        return $valueChanges;
    }
}
