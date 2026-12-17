<?php

namespace App\Models;

use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

class MemberActivityVisit extends Model
{
    protected $primaryKey = 'member_id';

    public $incrementing = false;

    protected $guarded = [];

    protected $casts = [
        'skills' => 'array',
        'boss_counts' => 'array',
        'seen' => 'boolean',
        'dismissed' => 'boolean',
        'recap' => 'array',
    ];

    public function record(Member $member): void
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

        if ($this->exists && $this->visited_at <= $now->subHours(2)->getTimestampMs()) {
            $this->recap = $this->snapshot(clone $activity, $skills, $now);
            $this->ended_at = $now->getTimestampMs();
            $this->seen = false;
            $this->dismissed = false;
        }

        $this->visited_at = $now->getTimestampMs();
        $this->skills = $skills;
        // Boss sessions continue for 30 minutes. Uploads allow five minutes of clock skew.
        $this->boss_counts = $activity->where('type', '=', 'boss')
            ->where('updated_at', '>=', $now->subMinutes(35))
            ->get(['id', 'data'])->pluck('data.count', 'id')->all();
        $this->save();
    }

    protected function snapshot(Builder $activity, array $skills, CarbonImmutable $now): array
    {
        $startedAt = max($this->visited_at, $now->subDays(ActivityEntry::DETAIL_RETENTION_DAYS)->getTimestampMs());
        $changes = [];

        if ($startedAt === $this->visited_at) {
            foreach (array_intersect_key($skills, $this->skills) as $memberId => $after) {
                $changes[] = ['member_id' => $memberId, 'before' => $this->skills[$memberId], 'after' => $after];
            }
        }

        $entries = [];
        $bossCounts = $this->boss_counts;
        $activity->where('occurred_at', '>', $startedAt)->orderByDesc('occurred_at')->orderByDesc('id');

        foreach ($activity->cursor() as $entry) {
            $item = $entry->toFeedEntry();

            if ($entry->type === 'boss' && isset($bossCounts[$entry->id])) {
                $item['data']['count'] -= $bossCounts[$entry->id];

                if ($item['data']['count'] <= 0) {
                    continue;
                }
                $item['started_at'] = $startedAt;
            }
            $entries[] = $item;
        }

        return ['started_at' => $startedAt, 'entries' => $entries, 'skills' => $changes];
    }
}
