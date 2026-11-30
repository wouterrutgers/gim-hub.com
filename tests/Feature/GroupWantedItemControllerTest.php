<?php

use Illuminate\Testing\TestResponse;

it('shares one target for equivalent items and lets the group remove it', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];

    $this->putJson($url, ['item_id' => 20716, 'target_quantity' => 5, 'expected_quantity' => null], $headers)->assertOk();
    $this->putJson($url, ['item_id' => 20714, 'target_quantity' => 3, 'expected_quantity' => 5], $headers)->assertOk();
    $this->getJson($url, $headers)->assertOk()->assertExactJson([
        ['item_id' => 20714, 'target_quantity' => 3],
    ]);

    $this->deleteJson("{$url}/20716", ['expected_quantity' => 3], $headers)->assertNoContent();
    $this->getJson($url, $headers)->assertOk()->assertExactJson([]);
});

it('keeps previously saved variants editable and gives exact removal its own target', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $group->wantedItems()->forceCreate(['item_id' => 25376, 'target_quantity' => 2]);

    $this->putJson($url, ['item_id' => 11920, 'target_quantity' => 3, 'expected_quantity' => null], $headers)
        ->assertConflict()->assertJsonPath('item_id', 25376);
    $this->putJson($url, [
        'item_id' => 25376, 'target_quantity' => 3, 'expected_quantity' => 2, 'exact_item_id' => true,
    ], $headers)->assertOk()->assertJsonPath('item_id', 25376);

    $group->wantedItems()->forceCreate(['item_id' => 11920, 'target_quantity' => 3]);
    $removal = ['expected_quantity' => 3, 'exact_item_id' => true];
    $this->deleteJson("$url/25376", $removal, $headers)->assertNoContent();
    $this->deleteJson("$url/25376", $removal, $headers)->assertNoContent();
    $this->getJson($url, $headers)->assertOk()->assertExactJson([
        ['item_id' => 11920, 'target_quantity' => 3],
    ]);
});

it('isolates wanted item reads and writes to the authenticated group', function (): void {
    $group = $this->createSnapshotGroup();
    $otherGroup = $this->createSnapshotGroup('other-group');
    $url = "/api/group/{$group->name}/wanted-items";
    $otherUrl = "/api/group/{$otherGroup->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $otherHeaders = ['Authorization' => $otherGroup->hash];
    $goal = ['item_id' => 11889, 'target_quantity' => 5];

    $this->putJson($url, [...$goal, 'expected_quantity' => null], $headers)->assertOk();
    $this->getJson($url, $otherHeaders)->assertUnauthorized();
    $this->getJson($otherUrl, $otherHeaders)->assertOk()->assertExactJson([]);
    $this->putJson($otherUrl, ['item_id' => 11889, 'target_quantity' => 1, 'expected_quantity' => null], $otherHeaders)->assertOk();
    $this->deleteJson("{$otherUrl}/11889", ['expected_quantity' => 1], $otherHeaders)->assertNoContent();

    $this->getJson($url, $headers)->assertOk()->assertExactJson([$goal]);
});

it('returns 422 for an unknown item or invalid target quantity without saving a goal', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];

    $this->putJson($url, ['item_id' => 999999, 'target_quantity' => 5, 'expected_quantity' => null], $headers)
        ->assertUnprocessable()->assertJsonValidationErrors('item_id');
    $this->putJson($url, ['item_id' => 27358, 'target_quantity' => 5, 'expected_quantity' => null], $headers)
        ->assertUnprocessable()->assertJsonValidationErrors('item_id');
    $this->putJson($url, ['item_id' => 11889, 'target_quantity' => 0, 'expected_quantity' => null], $headers)
        ->assertUnprocessable()->assertJsonValidationErrors('target_quantity');

    $this->getJson($url, $headers)->assertOk()->assertExactJson([]);
});

it('returns a conflict before a stale save or removal can overwrite a teammate’s target', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $goal = ['item_id' => 11889, 'target_quantity' => 5];

    $this->putJson($url, [...$goal, 'expected_quantity' => null], $headers)->assertOk();
    $this->putJson($url, [...$goal, 'target_quantity' => 7, 'expected_quantity' => 5], $headers)->assertOk();

    $this->putJson($url, [...$goal, 'target_quantity' => 9, 'expected_quantity' => 5], $headers)
        ->assertConflict()->assertJsonPath('target_quantity', 7);
    $this->deleteJson("{$url}/11889", ['expected_quantity' => 5], $headers)
        ->assertConflict()->assertJsonPath('target_quantity', 7);
    $this->getJson($url, $headers)->assertOk()->assertExactJson([[...$goal, 'target_quantity' => 7]]);
});

it('saves priority within each wanted item group and rejects stale placement without changing the quantity', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $bow = ['item_id' => 25862, 'target_quantity' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3];
    $place = function (array $goal, ?int $expectedQuantity, ?string $category, ?int $before = null, ?int $previousPriority = null) use ($url, $headers): TestResponse {
        return $this->putJson($url, [
            ...$goal,
            'expected_quantity' => $expectedQuantity,
            'placement' => [
                'category' => $category,
                'before_item_id' => $before,
                'expected_category' => $previousPriority === null ? null : 'Raids',
                'expected_priority' => $previousPriority,
            ],
        ], $headers);
    };

    $place($bow, null, 'Raids')->assertOk();
    $place($fang, null, 'raids', before: $bow['item_id'])->assertOk();
    $place($synapse, null, 'Tormented demons')->assertOk();
    $place([...$bow, 'target_quantity' => 5], 1, 'Raids', before: $fang['item_id'], previousPriority: 1)
        ->assertConflict()->assertJsonPath('goals.0.item_id', $fang['item_id']);

    $this->getJson($url, $headers)->assertOk()->assertExactJson([
        [...$fang, 'category' => 'Raids', 'priority' => 1],
        [...$synapse, 'category' => 'Tormented demons', 'priority' => 1],
        [...$bow, 'category' => 'Raids', 'priority' => 2],
    ]);

    $place($bow, 1, null, previousPriority: 2)->assertOk()->assertJsonPath('goals.0', $bow);
});

it('renames every goal in a wanted group while keeping priorities and other groups intact', function (): void {
    $group = $this->createSnapshotGroup();
    $otherGroup = $this->createSnapshotGroup('other-group');
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2, 'priority' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'priority' => 1, 'category' => 'Yama'];
    $group->wantedItems()->forceCreate([...$bow, 'category' => 'Raids']);
    $group->wantedItems()->forceCreate([...$fang, 'category' => 'Raids']);
    $group->wantedItems()->forceCreate($synapse);
    $otherGroup->wantedItems()->forceCreate([...$bow, 'category' => 'Raids']);

    $this->patchJson("$url/categories", ['category' => 'Raids', 'name' => 'yama'], $headers)
        ->assertConflict()->assertJsonPath('goals.0.category', 'Raids');

    $renamedGoals = [[...$bow, 'category' => 'ToA'], $synapse, [...$fang, 'category' => 'ToA']];
    $this->patchJson("$url/categories", ['category' => 'Raids', 'name' => 'ToA'], $headers)
        ->assertOk()->assertExactJson(['goals' => $renamedGoals]);
    $this->patchJson("$url/categories", ['category' => 'Raids', 'name' => 'CoX'], $headers)
        ->assertConflict()->assertJsonPath('goals.0.category', 'ToA');

    $this->getJson($url, $headers)->assertOk()->assertExactJson($renamedGoals);
    $this->getJson("/api/group/{$otherGroup->name}/wanted-items", ['Authorization' => $otherGroup->hash])
        ->assertOk()->assertExactJson([[...$bow, 'category' => 'Raids']]);
});

it('shares the wanted group order, rejects stale moves, and keeps the order when a goal joins a group', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'category' => 'Raids', 'priority' => 1];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category' => 'Yama', 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2];
    $group->wantedItems()->forceCreate($bow);
    $group->wantedItems()->forceCreate($synapse);
    $group->wantedItems()->forceCreate($fang);

    $this->patchJson("$url/categories/order", ['order' => ['Yama', 'Raids'], 'expected_order' => []], $headers)
        ->assertOk()->assertExactJson(['goals' => [
            $fang,
            [...$bow, 'category_position' => 2],
            [...$synapse, 'category_position' => 1],
        ]]);
    $this->patchJson("$url/categories/order", ['order' => ['Raids', 'Yama'], 'expected_order' => []], $headers)
        ->assertConflict();

    $this->putJson($url, [
        ...$fang,
        'expected_quantity' => 2,
        'placement' => [
            'category' => 'Raids',
            'before_item_id' => $bow['item_id'],
            'expected_category' => null,
            'expected_priority' => null,
        ],
    ], $headers)->assertOk()->assertJsonPath('category_position', 2);

    $this->getJson($url, $headers)->assertOk()->assertExactJson([
        [...$synapse, 'category_position' => 1],
        [...$fang, 'category' => 'Raids', 'category_position' => 2, 'priority' => 1],
        [...$bow, 'category_position' => 2, 'priority' => 2],
    ]);
});

it('reorders only the items in the selected wanted group and rejects stale or out of group moves', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'category' => 'Raids', 'category_position' => 2, 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2, 'category' => 'Raids', 'category_position' => 2, 'priority' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category' => 'Yama', 'category_position' => 1, 'priority' => 1];
    $group->wantedItems()->forceCreate($bow);
    $group->wantedItems()->forceCreate($fang);
    $group->wantedItems()->forceCreate($synapse);
    $originalOrder = [$bow['item_id'], $fang['item_id']];
    $newOrder = [$fang['item_id'], $bow['item_id']];

    $expectedGoals = [[...$fang, 'priority' => 1], $synapse, [...$bow, 'priority' => 2]];
    $this->patchJson("$url/categories/order", [
        'category' => 'Raids', 'order' => $newOrder, 'expected_order' => $originalOrder,
    ], $headers)->assertOk()->assertExactJson(['goals' => $expectedGoals]);
    $this->patchJson("$url/categories/order", [
        'category' => 'Raids', 'order' => $originalOrder, 'expected_order' => $originalOrder,
    ], $headers)->assertConflict();
    $this->patchJson("$url/categories/order", [
        'category' => 'Raids', 'order' => [$synapse['item_id'], $bow['item_id']], 'expected_order' => $newOrder,
    ], $headers)->assertConflict();

    $this->getJson($url, $headers)->assertOk()->assertExactJson($expectedGoals);
});
