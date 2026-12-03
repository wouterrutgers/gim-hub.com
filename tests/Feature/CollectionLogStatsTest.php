<?php

use App\Models\Group;
use App\Models\Member;
use Illuminate\Support\Facades\Http;

it('preserves independently collected stats and does not regress to older observations', function (): void {
    $group = Group::create(['name' => 'collection-stats', 'hash' => 'collection-stats-token']);
    Member::create(['group_id' => $group->id, 'name' => 'Alice']);
    $this->withHeader('Authorization', $group->hash);

    $url = "/api/group/{$group->name}/update-group-member";
    $this->postJson($url, [
        'name' => 'Alice',
        'collection_log_stats' => [
            ['key' => 'vorkath|personal best', 'value' => 7000],
            ['key' => 'barbarian assault|high-level gambles', 'value' => 180],
        ],
    ])->assertSuccessful();
    $this->postJson($url, [
        'name' => 'Alice',
        'collection_log_stats' => [
            ['key' => 'vorkath|personal best', 'value' => 9000],
            ['key' => 'barbarian assault|high-level gambles', 'value' => 150],
            ['key' => 'zulrah|personal best', 'value' => 6312],
        ],
    ])->assertSuccessful();
    $this->postJson($url, [
        'name' => 'Alice',
        'collection_log_stats' => [
            ['key' => 'vorkath|personal best', 'value' => 6543],
        ],
    ])->assertSuccessful();
    $this->postJson($url, [
        'name' => 'Alice',
        'collection_log_stats' => [
            ['key' => 'vorkath|personal best', 'value' => 0],
        ],
    ])->assertUnprocessable()->assertJsonValidationErrors('collection_log_stats.0.value');

    $this->getJson("/api/group/{$group->name}/get-group-data?from_time=2000-01-01")
        ->assertSuccessful()
        ->assertJsonPath('0.collection_log_stats', [
            ['key' => 'vorkath|personal best', 'value' => 6543],
            ['key' => 'barbarian assault|high-level gambles', 'value' => 180],
            ['key' => 'zulrah|personal best', 'value' => 6312],
        ]);
});

it('caches successful hiscores for ten minutes without caching failures or bypassing membership', function (): void {
    $this->freezeTime();
    $group = Group::create(['name' => 'hiscores-group', 'hash' => 'hiscores-token']);
    Member::create(['group_id' => $group->id, 'name' => 'Alice']);
    $otherGroup = Group::create(['name' => 'other-hiscores', 'hash' => 'other-hiscores-token']);
    Http::preventStrayRequests();
    Http::fake([
        'https://secure.runescape.com/m=hiscore_oldschool/index_lite.json?player=Alice' => Http::sequence()
            ->pushStatus(503)
            ->push(['activities' => [['name' => 'Vorkath', 'score' => 123]]])
            ->push(['activities' => [['name' => 'Vorkath', 'score' => 124]]]),
    ]);

    $url = "/api/group/{$group->name}/hiscores?name=Alice";
    $this->withHeader('Authorization', $group->hash);
    $this->getJson($url)->assertStatus(502);
    $this->getJson($url)->assertOk()->assertJsonPath('Vorkath', 123);
    $this->travel(599)->seconds();
    $this->getJson($url)->assertOk()->assertJsonPath('Vorkath', 123);
    Http::assertSentCount(2);
    $this->travel(1)->seconds();
    $this->getJson($url)->assertOk()->assertJsonPath('Vorkath', 124);
    $this->withHeader('Authorization', $otherGroup->hash)
        ->getJson("/api/group/{$otherGroup->name}/hiscores?name=Alice")
        ->assertNotFound();
    Http::assertSentCount(3);
});
