<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;

class MemberActivityVisit extends Model
{
    protected $primaryKey = 'member_id';

    public $incrementing = false;

    protected $guarded = [];

    protected $casts = [
        'skills' => 'array',
        'session_counts' => 'array',
    ];

    public function recap(Member $member, ?int $readAt): ?array
    {
        $now = CarbonImmutable::now();
        $teammates = Member::where('group_id', '=', $member->group_id)
            ->where('name', '!=', Member::SHARED_MEMBER)
            ->where('id', '!=', $member->id)->pluck('id');
        $skills = MemberProperty::whereIn('member_id', $teammates)->where('key', '=', 'skills')
            ->pluck('value', 'member_id')
            ->filter(fn (mixed $values): bool => is_array($values) && array_is_list($values) && count($values) === 24
                && array_all($values, fn (mixed $xp): bool => is_int($xp) && $xp >= 0 && $xp <= 4294967295))
            ->all();
        $activity = ActivityEntry::where('group_id', '=', $member->group_id)
            ->whereIn('member_id', $teammates)->where('is_weekly', '=', value: false)
            ->where('occurred_at', '<=', $now->getTimestampMs());

        if (! $this->exists || $this->read_at === $readAt) {
            $this->read_at = $now->getTimestampMs();
            $this->skills = $skills;
            // Boss and collection sessions can continue across the read boundary.
            $this->session_counts = $activity->whereIn('type', ['boss', 'collection'])
                ->where('updated_at', '>=', $now->subMinutes(35))
                ->get(['id', 'data'])->mapWithKeys(fn (ActivityEntry $entry): array => [
                    $entry->id => array_intersect_key($entry->data, array_flip(['count', 'quantity', 'value'])),
                ])->all();
            $this->save();

            return null;
        }

        $startedAt = max($this->read_at, $now->subDays(ActivityEntry::DETAIL_RETENTION_DAYS)->getTimestampMs());
        $changes = [];

        if ($startedAt === $this->read_at) {
            foreach (array_intersect_key($skills, $this->skills) as $memberId => $after) {
                $changes[] = ['member_id' => $memberId, 'before' => $this->skills[$memberId], 'after' => $after];
            }
        }

        $entries = [];
        $counts = $this->session_counts;
        $activity->where('occurred_at', '>', $startedAt)->orderByDesc('occurred_at')->orderByDesc('id');

        foreach ($activity->cursor() as $entry) {
            $item = $entry->toFeedEntry();

            if (isset($counts[$entry->id])) {
                foreach ($counts[$entry->id] as $field => $count) {
                    $item['data'][$field] -= $count;
                }

                if (($item['data']['count'] ?? $item['data']['quantity']) <= 0) {
                    continue;
                }

                $item['started_at'] = $startedAt;
            }

            $entries[] = $item;
        }

        return [
            'read_at' => $this->read_at,
            'started_at' => $startedAt,
            'ended_at' => $now->getTimestampMs(),
            'entries' => $entries,
            'skills' => $changes,
        ];
    }
}
