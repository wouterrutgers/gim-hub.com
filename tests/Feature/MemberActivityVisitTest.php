<?php

use App\Models\ActivityEntry;
use App\Models\Member;
use Illuminate\Support\Str;

it('accumulates group progress across visits and resets only when marked as read', function (): void {
    $this->freezeTime();
    $group = $this->createSnapshotGroup();
    $viewer = $this->createCompleteSnapshotMember($group);
    $teammate = $this->createCompleteSnapshotMember($group, 'Bob');
    $shared = $this->createCompleteSnapshotMember($group, Member::SHARED_MEMBER);
    $url = "/api/group/{$group->name}/members/{$viewer->id}/activity-visit";
    $start = now()->getTimestampMs();
    $boss = ActivityEntry::create([
        'member_id' => $teammate->id, 'group_id' => $group->id, 'source_id' => Str::uuid()->toString(),
        'revision' => 1, 'type' => 'boss', 'started_at' => $start - 60_000, 'occurred_at' => $start,
        'data' => ['boss' => 'Vorkath', 'count_type' => 'kill', 'count' => 3, 'total_count' => 103],
    ]);
    $this->withHeader('Authorization', $group->hash)->postJson($url)->assertExactJson(['recap' => null]);

    $this->travel(2)->minutes();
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

    $this->postJson($url)->assertOk()->assertJsonPath('recap.read_at', $start)
        ->assertJsonPath('recap.started_at', $start)->assertJsonPath('recap.ended_at', $end)
        ->assertJsonCount(2, 'recap.entries')->assertJsonPath('recap.entries.0.member_id', $viewer->id)
        ->assertJsonPath('recap.entries.1.id', $boss->id)
        ->assertJsonPath('recap.entries.1.started_at', $start)->assertJsonPath('recap.entries.1.data.count', 2)
        ->assertJsonPathCanonicalizing('recap.skills', [
            ['member_id' => $viewer->id, 'before' => array_fill(0, 24, 100), 'after' => array_fill(0, 24, 100)],
            ['member_id' => $teammate->id, 'before' => array_fill(0, 24, 100), 'after' => array_fill(0, 24, 200)],
        ]);

    $this->travel(5)->minutes();
    $boss->update(['revision' => 3, 'occurred_at' => now()->getTimestampMs(), 'data' => [...$boss->data, 'count' => 6]]);
    $teammate->getProperty('skills')->update(['value' => array_fill(0, 24, 300)]);
    $this->postJson($url)->assertJsonPath('recap.started_at', $start)
        ->assertJsonPath('recap.entries.0.data.count', 3)
        ->assertJsonFragment(['before' => array_fill(0, 24, 100), 'after' => array_fill(0, 24, 300)]);

    $read = now()->getTimestampMs();
    $this->patchJson($url, ['read_at' => $start])->assertExactJson(['recap' => null]);
    $this->travel(1)->minute();
    $boss->update(['revision' => 4, 'occurred_at' => now()->getTimestampMs(), 'data' => [...$boss->data, 'count' => 7]]);
    $teammate->getProperty('skills')->update(['value' => array_fill(0, 24, 350)]);

    $next = $this->postJson($url)->assertJsonPath('recap.started_at', $read)
        ->assertJsonPath('recap.entries.0.data.count', 1)->assertJsonFragment(['before' => array_fill(0, 24, 300)])
        ->json('recap');

    $this->patchJson($url, ['read_at' => $start])->assertExactJson(['recap' => $next]);
});

it('only shows new drops in a collection session after marking it as read on another device', function (): void {
    $this->freezeTime();
    $group = $this->createSnapshotGroup();
    $viewer = $this->createCompleteSnapshotMember($group);
    $teammate = $this->createCompleteSnapshotMember($group, 'Bob');
    $url = "/api/group/{$group->name}/members/{$viewer->id}/activity-visit";
    $start = now()->getTimestampMs();
    $this->withHeader('Authorization', $group->hash)->postJson($url)->assertOk();

    $this->travel(1)->minute();
    $drop = ActivityEntry::create([
        'member_id' => $teammate->id, 'group_id' => $group->id, 'source_id' => Str::uuid()->toString(),
        'revision' => 1, 'type' => 'collection', 'started_at' => now()->getTimestampMs(), 'occurred_at' => now()->getTimestampMs(),
        'data' => ['item_id' => 1, 'quantity' => 2, 'value' => 100],
    ]);
    $this->patchJson($url, ['read_at' => $start])->assertOk();
    $this->postJson($url)->assertJsonCount(0, 'recap.entries');

    $this->travel(1)->minute();
    $drop->update(['revision' => 2, 'occurred_at' => now()->getTimestampMs(), 'data' => [...$drop->data, 'quantity' => 3, 'value' => 150]]);
    $this->postJson($url)->assertJsonPath('recap.entries.0.data.quantity', 1)->assertJsonPath('recap.entries.0.data.value', 50);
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
        $this->patchJson($url, ['read_at' => now()->getTimestampMs()])->assertNotFound();
    }
});
