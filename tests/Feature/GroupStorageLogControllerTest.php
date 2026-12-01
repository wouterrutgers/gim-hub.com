<?php

use App\Models\Group;
use App\Models\Member;
use App\Models\StorageChange;

it('records only changes in shared item quantities between uploaded snapshots', function (): void {
    $this->freezeSecond();
    $group = Group::create(['name' => 'storage-group', 'hash' => 'storage-token']);
    $group->members()->createMany([['name' => 'Alice'], ['name' => 'Bob']]);
    $this->withHeader('Authorization', 'storage-token');
    $uploadUrl = '/api/group/storage-group/update-group-member';
    $logUrl = '/api/group/storage-group/storage-log';

    $this->postJson($uploadUrl, ['name' => 'Alice', 'shared_bank' => [995, 100, 4151, 2]])->assertOk();
    $this->postJson($uploadUrl, ['name' => 'Bob', 'shared_bank' => [4151, 2, 995, 100]])->assertOk();
    $this->getJson($logUrl)->assertOk()->assertJsonCount(0, 'entries');

    $this->travel(1)->seconds();
    $this->postJson($uploadUrl, ['name' => 'Bob', 'shared_bank' => [995, 75, 4151, 2, 385, 10]])->assertOk();
    $this->postJson($uploadUrl, ['name' => 'Alice', 'shared_bank' => [995, 75, 4151, 2, 385, 10]])->assertOk();
    $this->getJson($logUrl)->assertOk()
        ->assertJsonCount(1, 'entries')
        ->assertJsonPath('entries.0.recorded_at', now()->toISOString())
        ->assertJsonPath('entries.0.synced_by', 'Bob')
        ->assertJsonPath('entries.0.changes', [
            ['item_id' => 995, 'quantity' => -25],
            ['item_id' => 385, 'quantity' => 10],
        ]);

    $this->postJson($uploadUrl, ['name' => 'Alice', 'shared_bank' => [], 'bank' => [995, 1000]])->assertOk();
    $this->getJson($logUrl)->assertOk()
        ->assertJsonCount(2, 'entries')
        ->assertJsonPath('entries.0.changes', [
            ['item_id' => 995, 'quantity' => -75],
            ['item_id' => 4151, 'quantity' => -2],
            ['item_id' => 385, 'quantity' => -10],
        ]);
    expect($group->members()->where('name', '=', Member::SHARED_MEMBER)->sole()->properties()->sole()->value)->toBe([]);
});

it('paginates recent snapshots without returning history from another group', function (): void {
    $this->freezeSecond();
    $group = Group::create(['name' => 'storage-group', 'hash' => 'storage-token']);
    $otherGroup = Group::create(['name' => 'other-group', 'hash' => 'other-token']);
    $snapshot = ['synced_by' => 'Alice', 'changes' => [['item_id' => 995, 'quantity' => 1]]];
    $expired = StorageChange::create([...$snapshot, 'group_id' => $group->id, 'created_at' => now()->subDays(31)]);
    $entries = [];

    for ($index = 0; $index < 16; $index++) {
        $entries[] = StorageChange::create([...$snapshot, 'group_id' => $group->id])->id;
    }

    $other = StorageChange::create([...$snapshot, 'group_id' => $otherGroup->id]);
    $this->withHeader('Authorization', 'storage-token');
    $logUrl = '/api/group/storage-group/storage-log';
    $firstPage = $this->getJson($logUrl)->assertOk()->assertJsonCount(15, 'entries');
    expect(array_column($firstPage->json('entries'), 'id'))->toBe(array_slice(array_reverse($entries), 0, 15));

    $cursor = $firstPage->json('older_cursor');
    $this->getJson("{$logUrl}?before={$cursor}")->assertOk()
        ->assertJsonCount(1, 'entries')
        ->assertJsonPath('entries.0.id', $entries[0])
        ->assertJsonPath('older_cursor', null)
        ->assertJsonMissing(['id' => $expired->id])
        ->assertJsonMissing(['id' => $other->id]);
    $this->getJson('/api/group/other-group/storage-log')->assertUnauthorized();
});

it('returns all new snapshots across refreshes when more than one page was recorded', function (): void {
    $this->freezeSecond();
    $group = Group::create(['name' => 'storage-group', 'hash' => 'storage-token']);
    $entries = [];

    for ($index = 0; $index < 17; $index++) {
        $entries[] = StorageChange::create([
            'group_id' => $group->id,
            'synced_by' => 'Alice',
            'changes' => [['item_id' => 995, 'quantity' => 1]],
        ])->id;
    }

    $this->withHeader('Authorization', 'storage-token');
    $logUrl = '/api/group/storage-group/storage-log';
    $updates = $this->getJson("{$logUrl}?after={$entries[0]}")->assertOk();
    $updatedIds = array_column($updates->json('entries'), 'id');
    expect($updatedIds)->toBe(array_reverse(array_slice($entries, 1, 15)));

    $this->getJson("{$logUrl}?after={$updatedIds[0]}")->assertOk()
        ->assertJsonCount(1, 'entries')
        ->assertJsonPath('entries.0.id', $entries[16]);
});
