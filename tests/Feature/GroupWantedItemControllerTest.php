<?php

use Illuminate\Testing\TestResponse;

it('shares one target for equivalent items and lets the group remove it', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];

    $this->putJson($url, ['item_id' => 20716, 'target_quantity' => 5, 'expected_quantity' => null], $headers)->assertOk();
    $this->putJson($url, ['item_id' => 20714, 'target_quantity' => 3, 'expected_quantity' => 5], $headers)->assertOk();
    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [['item_id' => 20714, 'target_quantity' => 3, 'priority' => 1]], 'categories' => []]);

    $this->deleteJson("{$url}/20716", ['expected_quantity' => 3], $headers)->assertNoContent();
    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [], 'categories' => []]);
});

it('keeps previously saved variants editable and gives exact removal its own target', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $group->wantedItems()->forceCreate(['item_id' => 25376, 'target_quantity' => 2, 'priority' => 1]);

    $this->putJson($url, ['item_id' => 11920, 'target_quantity' => 3, 'expected_quantity' => null], $headers)
        ->assertConflict()->assertJsonPath('item_id', 25376);
    $this->putJson($url, [
        'item_id' => 25376, 'target_quantity' => 3, 'expected_quantity' => 2, 'exact_item_id' => true,
    ], $headers)->assertOk()->assertJsonPath('item_id', 25376);

    $group->wantedItems()->forceCreate(['item_id' => 11920, 'target_quantity' => 3, 'priority' => 2]);
    $removal = ['expected_quantity' => 3, 'exact_item_id' => true];
    $this->deleteJson("$url/25376", $removal, $headers)->assertNoContent();
    $this->deleteJson("$url/25376", $removal, $headers)->assertNoContent();
    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [['item_id' => 11920, 'target_quantity' => 3, 'priority' => 2]], 'categories' => []]);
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
    $this->getJson($otherUrl, $otherHeaders)->assertOk()->assertExactJson(['goals' => [], 'categories' => []]);
    $this->putJson($otherUrl, ['item_id' => 11889, 'target_quantity' => 1, 'expected_quantity' => null], $otherHeaders)->assertOk();
    $this->deleteJson("{$otherUrl}/11889", ['expected_quantity' => 1], $otherHeaders)->assertNoContent();

    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [[...$goal, 'priority' => 1]], 'categories' => []]);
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

    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [], 'categories' => []]);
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
    $this->getJson($url, $headers)->assertOk()->assertExactJson(['goals' => [[...$goal, 'target_quantity' => 7, 'priority' => 1]], 'categories' => []]);
});

it('saves priority within each wanted item group and rejects stale placement without changing the quantity', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $bow = ['item_id' => 25862, 'target_quantity' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3];
    $place = function (array $goal, ?int $expectedQuantity, ?int $category, ?int $before = null, ?int $previousPriority = null, ?array $newCategory = null) use ($url, $headers): TestResponse {
        return $this->putJson($url, [
            ...$goal,
            'expected_quantity' => $expectedQuantity,
            'placement' => [
                'category_id' => $category,
                'before_item_id' => $before,
                'expected_category_id' => $previousPriority === null ? null : $category,
                'expected_priority' => $previousPriority,
                ...($newCategory === null ? [] : ['new_category' => $newCategory]),
            ],
        ], $headers);
    };

    $raids = $place($bow, null, null, newCategory: ['name' => 'Raids', 'parent_id' => null])->assertOk()->json('category_id');
    $place($fang, null, $raids, before: $bow['item_id'])->assertOk();
    $demons = $place($synapse, null, null, newCategory: ['name' => 'Tormented demons', 'parent_id' => null])->assertOk()->json('category_id');
    $place([...$bow, 'target_quantity' => 5], 1, $raids, before: $fang['item_id'], previousPriority: 1)
        ->assertConflict()->assertJsonPath('goals.0.item_id', $fang['item_id']);

    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', [
        [...$fang, 'category_id' => $raids, 'priority' => 1],
        [...$synapse, 'category_id' => $demons, 'priority' => 1],
        [...$bow, 'category_id' => $raids, 'priority' => 2],
    ]);

    $this->putJson($url, [
        ...$bow,
        'expected_quantity' => 1,
        'placement' => [
            'category_id' => null, 'before_item_id' => null, 'expected_category_id' => $raids, 'expected_priority' => 2,
        ],
    ], $headers)->assertOk()->assertJsonPath('goals.0', [...$bow, 'priority' => 1]);
});

it('renames every goal in a wanted group while keeping priorities and other groups intact', function (): void {
    $group = $this->createSnapshotGroup();
    $otherGroup = $this->createSnapshotGroup('other-group');
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'position' => 1]);
    $yama = $group->wantedCategories()->create(['name' => 'Yama', 'position' => 2]);
    $otherRaids = $otherGroup->wantedCategories()->create(['name' => 'Raids', 'position' => 1]);
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'category_id' => $raids->id, 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2, 'category_id' => $raids->id, 'priority' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category_id' => $yama->id, 'priority' => 1];
    $group->wantedItems()->forceCreate($bow);
    $group->wantedItems()->forceCreate($fang);
    $group->wantedItems()->forceCreate($synapse);
    $otherGroup->wantedItems()->forceCreate([...$bow, 'category_id' => $otherRaids->id]);

    $rename = fn (string $name): TestResponse => $this->patchJson("$url/categories/{$raids->id}", [
        'name' => $name, 'parent_id' => null, 'expected_name' => 'Raids', 'expected_parent_id' => null,
    ], $headers);

    $rename('yama')->assertConflict()->assertJsonPath('categories.0.name', 'Raids');
    $rename('ToA')->assertOk()->assertJsonPath('categories.0.name', 'ToA')->assertJsonPath('goals', [$bow, $synapse, $fang]);
    $rename('CoX')->assertConflict()->assertJsonPath('categories.0.name', 'ToA');

    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', [$bow, $synapse, $fang]);
    $this->getJson("/api/group/{$otherGroup->name}/wanted-items", ['Authorization' => $otherGroup->hash])
        ->assertOk()->assertJsonPath('categories.0.name', 'Raids')->assertJsonPath('goals', [[...$bow, 'category_id' => $otherRaids->id]]);
});

it('shares the wanted group order, rejects stale moves, and keeps the order when a goal joins a group', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'position' => 1]);
    $yama = $group->wantedCategories()->create(['name' => 'Yama', 'position' => 2]);
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'category_id' => $raids->id, 'priority' => 1];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category_id' => $yama->id, 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2];
    $group->wantedItems()->forceCreate($bow);
    $group->wantedItems()->forceCreate($synapse);
    $group->wantedItems()->forceCreate([...$fang, 'priority' => 1]);
    $order = [$yama->id, $raids->id];
    $previous = [$raids->id, $yama->id];

    $this->patchJson("$url/categories/order", ['order' => $order, 'expected_order' => $previous], $headers)
        ->assertOk()->assertJsonPath('categories.0.id', $yama->id)->assertJsonPath('categories.1.id', $raids->id)
        ->assertJsonPath('goals', [$bow, $synapse, [...$fang, 'priority' => 1]]);
    $this->patchJson("$url/categories/order", ['order' => $previous, 'expected_order' => $previous], $headers)->assertConflict();

    $this->putJson($url, [
        ...$fang,
        'expected_quantity' => 2,
        'placement' => [
            'category_id' => $raids->id,
            'before_item_id' => $bow['item_id'],
            'expected_category_id' => null,
            'expected_priority' => 1,
        ],
    ], $headers)->assertOk()->assertJsonPath('categories.1.id', $raids->id);

    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', [
        $synapse,
        [...$fang, 'category_id' => $raids->id, 'priority' => 1],
        [...$bow, 'priority' => 2],
    ]);
});

it('reorders only the items in the selected wanted group and rejects stale or out of group moves', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $parent = $group->wantedCategories()->create(['name' => 'Group content', 'position' => 1]);
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'parent_id' => $parent->id, 'position' => 1]);
    $yama = $group->wantedCategories()->create(['name' => 'Yama', 'parent_id' => $parent->id, 'position' => 2]);
    $bow = ['item_id' => 25862, 'target_quantity' => 1, 'category_id' => $raids->id, 'priority' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2, 'category_id' => $raids->id, 'priority' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category_id' => $yama->id, 'priority' => 1];
    $group->wantedItems()->forceCreate($bow);
    $group->wantedItems()->forceCreate($fang);
    $group->wantedItems()->forceCreate($synapse);
    $originalOrder = [$bow['item_id'], $fang['item_id']];
    $newOrder = [$fang['item_id'], $bow['item_id']];

    $expectedGoals = [[...$fang, 'priority' => 1], $synapse, [...$bow, 'priority' => 2]];
    $this->patchJson("$url/categories/order", [
        'category_id' => $raids->id, 'order' => $newOrder, 'expected_order' => $originalOrder,
    ], $headers)->assertOk()->assertJsonPath('goals', $expectedGoals);
    $this->patchJson("$url/categories/order", [
        'category_id' => $raids->id, 'order' => $originalOrder, 'expected_order' => $originalOrder,
    ], $headers)->assertConflict();
    $this->patchJson("$url/categories/order", [
        'category_id' => $raids->id, 'order' => [$synapse['item_id'], $fang['item_id']], 'expected_order' => $newOrder,
    ], $headers)->assertConflict();

    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', $expectedGoals);
});

it('orders ungrouped goals separately from named groups and keeps their priorities on subsequent saves', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'position' => 1]);
    $bow = ['item_id' => 25862, 'target_quantity' => 1];
    $fang = ['item_id' => 26219, 'target_quantity' => 2];
    $synapse = ['item_id' => 29580, 'target_quantity' => 3, 'category_id' => $raids->id, 'priority' => 1];

    $this->putJson($url, [...$bow, 'expected_quantity' => null], $headers)->assertOk()->assertJsonPath('priority', 1);
    $this->putJson($url, [...$fang, 'expected_quantity' => null], $headers)->assertOk()->assertJsonPath('priority', 2);
    $group->wantedItems()->forceCreate($synapse);
    $originalOrder = [$bow['item_id'], $fang['item_id']];
    $newOrder = [$fang['item_id'], $bow['item_id']];
    $reorder = ['category_id' => null, 'order' => $newOrder, 'expected_order' => $originalOrder];

    $this->patchJson("$url/categories/order", $reorder, $headers)->assertOk()
        ->assertJsonPath('goals', [[...$fang, 'priority' => 1], $synapse, [...$bow, 'priority' => 2]]);
    $this->patchJson("$url/categories/order", $reorder, $headers)->assertConflict();
    $this->patchJson("$url/categories/order", [...$reorder, 'expected_order' => $newOrder, 'order' => [$synapse['item_id'], $fang['item_id']]], $headers)->assertConflict();

    $hasta = ['item_id' => 11889, 'target_quantity' => 5];
    $this->putJson($url, [...$hasta, 'expected_quantity' => null], $headers)->assertOk()->assertJsonPath('priority', 3);
    $this->putJson($url, [
        ...$hasta,
        'expected_quantity' => 5,
        'placement' => [
            'category_id' => null, 'before_item_id' => $fang['item_id'], 'expected_category_id' => null, 'expected_priority' => 3,
        ],
    ], $headers)->assertOk()->assertJsonPath('priority', 1);

    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', [
        $synapse, [...$hasta, 'priority' => 1], [...$fang, 'priority' => 2], [...$bow, 'priority' => 3],
    ]);
});

it('moves and reorders child groups without changing their goals or allowing invalid hierarchy changes', function (): void {
    $group = $this->createSnapshotGroup();
    $otherGroup = $this->createSnapshotGroup('other-group');
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $parent = $group->wantedCategories()->create(['name' => 'Group content', 'position' => 1]);
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'position' => 2]);
    $otherParent = $otherGroup->wantedCategories()->create(['name' => 'Other group', 'position' => 1]);
    $goal = ['item_id' => 25862, 'target_quantity' => 1, 'category_id' => $raids->id, 'priority' => 1];
    $group->wantedItems()->forceCreate($goal);
    $gwd = $this->postJson("$url/categories", ['name' => 'God Wars Dungeon', 'parent_id' => $parent->id], $headers)
        ->assertOk()->json('category_id');

    $move = [
        'name' => 'Raids', 'parent_id' => $parent->id, 'expected_name' => 'Raids', 'expected_parent_id' => null,
    ];
    $this->putJson($url, [
        ...$goal,
        'target_quantity' => 5,
        'expected_quantity' => 1,
        'placement' => [
            'category_id' => $otherParent->id, 'before_item_id' => null,
            'expected_category_id' => $raids->id, 'expected_priority' => 1,
        ],
    ], $headers)->assertConflict()->assertJsonPath('goals', [$goal]);
    $this->patchJson("$url/categories/{$raids->id}", [...$move, 'parent_id' => $otherParent->id], $headers)->assertConflict();
    $this->patchJson("$url/categories/{$raids->id}", $move, $headers)->assertOk()->assertJsonPath('goals', [$goal]);
    $this->patchJson("$url/categories/{$raids->id}", [...$move, 'parent_id' => null], $headers)->assertConflict();
    $this->patchJson("$url/categories/{$parent->id}", [
        'name' => 'Group content', 'parent_id' => $raids->id, 'expected_name' => 'Group content', 'expected_parent_id' => null,
    ], $headers)->assertConflict();
    $this->postJson("$url/categories", ['name' => 'RAIDS', 'parent_id' => $parent->id], $headers)->assertConflict();

    $this->patchJson("$url/categories/order", [
        'parent_id' => $parent->id, 'order' => [$raids->id, $gwd], 'expected_order' => [$gwd, $raids->id],
    ], $headers)->assertOk()->assertJsonPath('goals', [$goal]);

    $this->deleteJson("$url/categories/{$parent->id}", [], $headers)->assertConflict();
    $this->deleteJson("$url/categories/{$raids->id}", [], $headers)->assertConflict();
    $this->getJson($url, $headers)->assertOk()->assertJsonPath('goals', [$goal])
        ->assertJsonPath('categories', [
            ['id' => $parent->id, 'name' => 'Group content', 'parent_id' => null, 'position' => 1],
            ['id' => $raids->id, 'name' => 'Raids', 'parent_id' => $parent->id, 'position' => 1],
            ['id' => $gwd, 'name' => 'God Wars Dungeon', 'parent_id' => $parent->id, 'position' => 2],
        ]);

    $this->deleteJson("$url/categories/$gwd", [], $headers)->assertOk()->assertJsonCount(2, 'categories');
});

it('creates deeply nested wanted groups and moves whole branches without allowing cycles', function (): void {
    $group = $this->createSnapshotGroup();
    $url = "/api/group/{$group->name}/wanted-items";
    $headers = ['Authorization' => $group->hash];
    $content = $group->wantedCategories()->create(['name' => 'Group content', 'position' => 1]);
    $raids = $group->wantedCategories()->create(['name' => 'Raids', 'parent_id' => $content->id, 'position' => 1]);
    $solo = $group->wantedCategories()->create(['name' => 'Solo content', 'position' => 2]);
    $bosses = $group->wantedCategories()->create(['name' => 'Bosses', 'parent_id' => $solo->id, 'position' => 1]);

    $gwd = $this->postJson("$url/categories", ['name' => 'God Wars Dungeon', 'parent_id' => $raids->id], $headers)
        ->assertOk()->json('category_id');
    $bandos = $this->putJson($url, [
        'item_id' => 11889, 'target_quantity' => 1, 'expected_quantity' => null,
        'placement' => [
            'category_id' => null, 'before_item_id' => null, 'expected_category_id' => null, 'expected_priority' => null,
            'new_category' => ['name' => 'Bandos', 'parent_id' => $gwd],
        ],
    ], $headers)->assertOk()->json('category_id');

    $move = [
        'name' => 'Raids', 'parent_id' => $bosses->id, 'expected_name' => 'Raids', 'expected_parent_id' => $content->id,
    ];
    $this->patchJson("$url/categories/{$raids->id}", [...$move, 'parent_id' => $bandos], $headers)->assertConflict();
    $this->patchJson("$url/categories/{$raids->id}", [...$move, 'parent_id' => $raids->id], $headers)->assertConflict();
    $this->patchJson("$url/categories/{$raids->id}", $move, $headers)->assertOk();

    $this->getJson($url, $headers)->assertOk()
        ->assertJsonFragment(['id' => $raids->id, 'name' => 'Raids', 'parent_id' => $bosses->id, 'position' => 1])
        ->assertJsonFragment(['id' => $gwd, 'name' => 'God Wars Dungeon', 'parent_id' => $raids->id, 'position' => 1])
        ->assertJsonFragment(['id' => $bandos, 'name' => 'Bandos', 'parent_id' => $gwd, 'position' => 1])
        ->assertJsonPath('goals', [['item_id' => 11889, 'target_quantity' => 1, 'category_id' => $bandos, 'priority' => 1]]);
});
