<?php

use App\Models\Group;
use App\Models\Member;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Redis;

beforeEach(function (): void {
    config(['services.live.url' => 'wss://example.test/live', 'database.redis.live.url' => 'redis://example.test']);
    $this->group = Group::create(['name' => 'live', 'hash' => 'live-token']);
    $this->member = $this->group->members()->create(['name' => 'Alice']);
    $this->withHeader('Authorization', $this->group->hash);
});

it('limits viewing and publishing to the authenticated group', function (): void {
    $other = Group::create(['name' => 'other', 'hash' => 'other-token']);
    $bob = $other->members()->create(['name' => 'Bob']);

    $this->postJson("/api/group/live/live/{$bob->id}/watch")->assertNotFound();
    $this->withHeader('X-Live-Session', bin2hex(random_bytes(16)))
        ->postJson('/api/group/live/live/check', ['name' => 'Bob'])->assertNotFound();
});

it('issues separate watch and publish tickets only for the current session with viewer demand', function (): void {
    $this->group->members()->create(['name' => Member::SHARED_MEMBER]);
    $session = bin2hex(random_bytes(16));
    $key = "gimhub:live:{$this->group->id}:{$this->member->id}";
    $values = ["{$key}:demand" => bin2hex(random_bytes(16))];
    $redis = Mockery::mock();
    Redis::shouldReceive('connection')->with('live')->andReturn($redis);
    $redis->allows('get')->andReturnUsing(function (string $key) use (&$values): ?string {
        return $values[$key] ?? null;
    });
    $redis->allows('setex')->andReturnUsing(function (string $key, int $ttl, string $value) use (&$values): bool {
        $values[$key] = $value;

        return true;
    });

    $watch = "/api/group/live/live/{$this->member->id}/watch";
    $this->postJson($watch)->assertNotFound();
    $this->withHeader('X-Live-Session', $session)
        ->postJson('/api/group/live/live/check', ['name' => 'Alice'])
        ->assertExactJson(['live_requested' => false]);

    $viewer = $this->postJson($watch)->assertOk()->json('ticket');
    $values["{$key}:demand"] = $session;
    $publisher = $this->postJson('/api/group/live/update-group-member', ['name' => 'Alice'])
        ->assertJsonPath('live_requested', true)
        ->assertJsonPath('members', [['id' => $this->member->id, 'name' => 'Alice']])
        ->json('ticket');

    foreach (['watch' => $viewer, 'publish' => $publisher] as $role => $ticket) {
        expect(json_decode($values["gimhub:live:ticket:{$ticket}"], associative: true))->toEqual([
            'role' => $role, 'group' => $this->group->id, 'member' => $this->member->id, 'session' => $session,
        ]);
    }
});

it('keeps normal member synchronization running during a streaming outage', function (): void {
    Exceptions::fake();
    Redis::shouldReceive('connection')->with('live')->andThrow(new RuntimeException('Live relay unavailable'));

    $this->withHeader('X-Live-Session', bin2hex(random_bytes(16)))
        ->postJson('/api/group/live/update-group-member', ['name' => 'Alice', 'bank' => [995, 10]])
        ->assertOk()->assertJsonPath('live_requested', false);

    $this->getJson('/api/group/live/get-group-data?from_time=2000-01-01')
        ->assertJsonPath('0.bank', [995, 10])->assertJsonPath('0.live_available', false);
    Exceptions::assertReported(RuntimeException::class);
});
