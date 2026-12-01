<?php

use App\Models\Member;
use App\Models\MemberActivityDay;
use Carbon\CarbonImmutable;
use Illuminate\Support\Str;

it('keeps the value of every reported drop and its individual record through retries, corrections and pruning', function (): void {
    $this->travelTo(CarbonImmutable::parse('2026-12-10 12:00:00 UTC'));
    $group = $this->createSnapshotGroup();
    $member = $this->createCompleteSnapshotMember($group);
    $post = fn (array $drops) => $this->withHeader('Authorization', $group->hash)
        ->postJson("/api/group/{$group->name}/update-group-member", ['name' => $member->name, 'activity_updates' => $drops])
        ->assertSuccessful();

    $repeat = $this->activityUpdate('loot', ['item_id' => 4151, 'quantity' => 1, 'value' => 400_000, 'source' => 'Abyssal Sire', 'new_collection_item' => false]);
    $otherRepeat = [...$repeat, 'id' => Str::uuid()->toString()];
    $feathers = $this->activityUpdate('loot', ['item_id' => 314, 'quantity' => 10, 'value' => 60, 'source' => 'Chicken', 'new_collection_item' => false]);
    $unlock = $this->activityUpdate('loot', ['item_id' => 11840, 'quantity' => 1, 'value' => 0, 'source' => 'Collection log', 'new_collection_item' => true]);
    $priced = [...$unlock, 'revision' => 2, 'data' => [...$unlock['data'], 'quantity' => 2, 'value' => 650_000, 'source' => 'Spiritual mage']];

    $post([$repeat, $otherRepeat, $feathers, $unlock]);
    $post([$priced]);
    $post([$repeat, $otherRepeat, $feathers, $unlock]);

    $day = MemberActivityDay::sole();
    expect($day->loot_value)->toBe(1_450_060);
    expect($day->best_drop)->toMatchArray([
        'item_id' => 11840, 'quantity' => 2, 'value' => 650_000,
        'source' => 'Spiritual mage', 'occurred_at' => $priced['occurred_at'],
    ]);

    $post([[...$priced, 'revision' => 3, 'data' => [...$priced['data'], 'value' => 100_000]]]);
    $this->travelTo(now()->addDays(35));
    $this->artisan('activity:prune')->assertSuccessful();
    $post([$priced]);

    $this->assertDatabaseEmpty('member_loot_drops');
    expect($day->refresh()->loot_value)->toBe(900_060);
    expect($day->best_drop)->toMatchArray(['item_id' => 4151, 'quantity' => 1, 'value' => 400_000]);
});

it('marks successful uploads once per player and UTC day and assigns delayed loot to the day of the drop', function (): void {
    $this->travelTo(CarbonImmutable::parse('2027-01-01 00:01:00 UTC'));
    $group = $this->createSnapshotGroup();
    $alice = $this->createCompleteSnapshotMember($group);
    $bob = $this->createCompleteSnapshotMember($group, 'Bob');
    $this->createCompleteSnapshotMember($group, Member::SHARED_MEMBER);
    $url = "/api/group/{$group->name}/update-group-member";
    $lastNight = now()->subMinutes(2)->getTimestampMs();
    $drop = $this->activityUpdate('loot', ['item_id' => 314, 'quantity' => 1, 'value' => 7, 'source' => 'Chicken', 'new_collection_item' => false]);
    $drop['started_at'] = $drop['occurred_at'] = $lastNight;

    $this->withHeader('Authorization', $group->hash)->postJson($url, ['name' => $alice->name, 'activity_updates' => [$drop]])->assertSuccessful();

    foreach ([$alice->name, $bob->name, Member::SHARED_MEMBER] as $name) {
        $this->postJson($url, ['name' => $name])->assertSuccessful();
    }

    $this->assertDatabaseCount('member_activity_days', 3);
    $this->assertDatabaseHas('member_activity_days', ['member_id' => $alice->id, 'day' => '2026-12-31', 'was_active' => false, 'loot_value' => 7]);

    foreach ([$alice, $bob] as $member) {
        $this->assertDatabaseHas('member_activity_days', ['member_id' => $member->id, 'day' => '2027-01-01', 'was_active' => true, 'loot_value' => 0]);
    }

    $this->travelTo(now()->addDay());
    $this->postJson($url, ['name' => $alice->name, 'activity_updates' => [['type' => 'loot']]])->assertUnprocessable();
    $this->assertDatabaseMissing('member_activity_days', ['day' => '2027-01-02']);

    $this->travelTo(now()->addDays(31));
    $this->artisan('activity:prune')->assertSuccessful();
    $this->assertDatabaseEmpty('member_loot_drops');
    $this->assertDatabaseHas('member_activity_days', ['member_id' => $alice->id, 'day' => '2026-12-31', 'loot_value' => 7]);
});
