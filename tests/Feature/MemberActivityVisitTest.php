<?php

use App\Models\ActivityEntry;
use App\Models\Member;
use Illuminate\Support\Str;

it('freezes teammate progress since the last visible visit after two hours away', function (): void {
    $this->freezeTime();
    $group = $this->createSnapshotGroup();
    $viewer = $this->createCompleteSnapshotMember($group);
    $teammate = $this->createCompleteSnapshotMember($group, 'Bob');
    $shared = $this->createCompleteSnapshotMember($group, Member::SHARED_MEMBER);
    $url = "/api/group/{$group->name}/members/{$viewer->id}/activity-visit";
    $this->withHeader('Authorization', $group->hash)->postJson($url)->assertExactJson(['recap' => null]);

    $this->travel(119)->minutes();
    $start = now()->getTimestampMs();
    $boss = ActivityEntry::create([
        'member_id' => $teammate->id, 'group_id' => $group->id, 'source_id' => Str::uuid()->toString(),
        'revision' => 1, 'type' => 'boss', 'started_at' => $start - 60_000, 'occurred_at' => $start,
        'data' => ['boss' => 'Vorkath', 'count_type' => 'kill', 'count' => 3, 'total_count' => 103],
    ]);
    $this->postJson($url)->assertExactJson(['recap' => null]);

    $this->travel(2)->hours();
    $end = now()->getTimestampMs();
    $boss->update(['revision' => 2, 'occurred_at' => $start + 1000, 'data' => [...$boss->data, 'count' => 5, 'total_count' => 105]]);
    $teammate->getProperty('skills')->update(['value' => array_fill(0, 24, 200)]);

    foreach ([$viewer, $shared] as $member) {
        ActivityEntry::create([
            'member_id' => $member->id, 'group_id' => $group->id, 'source_id' => Str::uuid()->toString(),
            'revision' => 1, 'type' => 'quest', 'started_at' => $end, 'occurred_at' => $end,
            'data' => ['quest_id' => 0, 'quest_name' => 'Druidic Ritual'],
        ]);
    }

    $recap = $this->postJson($url)->assertOk()
        ->assertJsonPath('recap.started_at', $start)->assertJsonPath('recap.ended_at', $end)
        ->assertJsonCount(1, 'recap.entries')->assertJsonPath('recap.entries.0.id', $boss->id)
        ->assertJsonPath('recap.entries.0.started_at', $start)->assertJsonPath('recap.entries.0.data.count', 2)
        ->assertJsonPath('recap.skills', [['member_id' => $teammate->id, 'before' => array_fill(0, 24, 100), 'after' => array_fill(0, 24, 200)]])
        ->json('recap');

    $this->travel(5)->minutes();
    $boss->update(['revision' => 3, 'occurred_at' => now()->getTimestampMs(), 'data' => [...$boss->data, 'count' => 6]]);
    $teammate->getProperty('skills')->update(['value' => array_fill(0, 24, 300)]);
    $this->postJson($url, ['ended_at' => $end])->assertExactJson(['recap' => ['ended_at' => $end, 'seen' => false, 'dismissed' => false]]);
    $this->patchJson($url, ['ended_at' => $end, 'action' => 'dismiss'])
        ->assertExactJson(['recap' => ['ended_at' => $end, 'seen' => true, 'dismissed' => true]]);
    $this->patchJson($url, ['ended_at' => $end, 'action' => 'seen'])->assertJsonPath('recap.dismissed', true);
    $this->postJson($url)->assertExactJson(['recap' => [...$recap, 'seen' => true, 'dismissed' => true]]);

    $this->travel(2)->hours();
    $boss->update(['revision' => 4, 'occurred_at' => $boss->occurred_at + 1000]);
    $next = $this->postJson($url, ['ended_at' => $end])->assertJsonPath('recap.ended_at', now()->getTimestampMs())
        ->assertJsonPath('recap.seen', false)->assertJsonPath('recap.dismissed', false)
        ->assertJsonCount(0, 'recap.entries')->json('recap');

    foreach (['seen', 'dismiss'] as $action) {
        $this->patchJson($url, ['ended_at' => $end, 'action' => $action])->assertExactJson(['recap' => $next]);
    }
});

it('syncs a seen recap without dismissing it', function (): void {
    $this->freezeTime();
    $group = $this->createSnapshotGroup();
    $viewer = $this->createCompleteSnapshotMember($group);
    $url = "/api/group/{$group->name}/members/{$viewer->id}/activity-visit";
    $this->withHeader('Authorization', $group->hash)->postJson($url)->assertOk();
    $this->travel(2)->hours();
    $recap = $this->postJson($url)->assertOk()->json('recap');
    $end = $recap['ended_at'];

    $this->patchJson($url, ['ended_at' => $end, 'action' => 'seen'])->assertOk();

    $this->postJson($url, ['ended_at' => $end])->assertExactJson(['recap' => ['ended_at' => $end, 'seen' => true, 'dismissed' => false]]);
    $this->postJson($url)->assertExactJson(['recap' => [...$recap, 'seen' => true]]);
});

it('clips long absences to the last 30 days without using older skill totals', function (): void {
    $this->freezeTime();
    $group = $this->createSnapshotGroup();
    $viewer = $this->createCompleteSnapshotMember($group);
    $teammate = $this->createCompleteSnapshotMember($group, 'Bob');
    $url = "/api/group/{$group->name}/members/{$viewer->id}/activity-visit";
    $this->withHeader('Authorization', $group->hash)->postJson($url)->assertOk();
    $this->travel(32)->days();

    foreach ([31, 1] as $days) {
        $time = now()->subDays($days)->getTimestampMs();
        ActivityEntry::create([
            'member_id' => $teammate->id, 'group_id' => $group->id, 'source_id' => Str::uuid()->toString(),
            'revision' => 1, 'type' => 'quest', 'started_at' => $time, 'occurred_at' => $time,
            'data' => ['quest_id' => $days, 'quest_name' => 'A quest'],
        ]);
    }

    $this->postJson($url)->assertOk()->assertJsonPath('recap.started_at', now()->subDays(30)->getTimestampMs())
        ->assertJsonPath('recap.skills', [])->assertJsonCount(1, 'recap.entries')->assertJsonPath('recap.entries.0.data.quest_id', 1);
});

it('returns 404 for another group member or shared storage', function (): void {
    $group = $this->createSnapshotGroup();
    $other = $this->createCompleteSnapshotMember($this->createSnapshotGroup('other-group'));
    $shared = Member::create(['group_id' => $group->id, 'name' => Member::SHARED_MEMBER]);
    $this->withHeader('Authorization', $group->hash);

    foreach ([$other, $shared] as $member) {
        $url = "/api/group/{$group->name}/members/{$member->id}/activity-visit";
        $this->postJson($url)->assertNotFound();
        $this->patchJson($url, ['ended_at' => now()->getTimestampMs(), 'action' => 'dismiss'])->assertNotFound();
    }
});
