<?php

namespace App\Domain;

use App\Models\Member;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\Redis;

class LiveView
{
    protected static function enabled(): bool
    {
        return filled(config('services.live.url')) && filled(config('database.redis.live.url'));
    }

    protected static function key(Member $member): string
    {
        return "gimhub:live:{$member->group_id}:{$member->id}";
    }

    /** @return list<int> */
    public static function available(Collection $members): array
    {
        if (! static::enabled() || $members->isEmpty()) {
            return [];
        }

        return rescue(function () use ($members): array {
            $keys = $members->map(fn (Member $member): string => static::key($member).':session');
            $sessions = Redis::connection('live')->mget($keys->all());

            return $members->filter(fn (Member $member, int $index): bool => $member->name !== Member::SHARED_MEMBER
                && ! is_null($sessions[$index]))->pluck('id')->all();
        }, []);
    }

    /** @return array{live_requested: bool, ticket?: string, url?: string, members?: list<array{id: int, name: string}>}|null */
    public static function check(Member $member): ?array
    {
        $session = request()->header('X-Live-Session');

        if (is_null($session) || ! static::enabled() || $member->name === Member::SHARED_MEMBER) {
            return null;
        }

        $idle = ['live_requested' => false];

        return rescue(function () use ($member, $session, $idle): array {
            $key = static::key($member);
            $redis = Redis::connection('live');

            if ($session === 'off') {
                $redis->eval(<<<'LUA'
                    if redis.call('get', KEYS[1]) == ARGV[1] then
                        return redis.call('del', KEYS[1])
                    end
                    return 0
                    LUA, 1, "{$key}:session", request()->header('X-Live-Previous', ''));

                return $idle;
            }

            if (! preg_match('/\A[a-f0-9]{32}\z/', $session)) {
                return $idle;
            }

            $redis->setex("{$key}:session", 15, $session);

            if ($redis->get("{$key}:demand") !== $session) {
                return $idle;
            }

            $members = Member::where('group_id', '=', $member->group_id)
                ->where('name', '!=', Member::SHARED_MEMBER)
                ->get(['id', 'name']);

            $response = ['live_requested' => true, 'members' => $members->toArray()];

            if (request()->header('X-Live-Connected') === '1') {
                return $response;
            }

            return $response + static::ticket($member, $session, 'publish');
        }, $idle);
    }

    /** @return array{ticket: string, url: string}|null */
    public static function watch(Member $member): ?array
    {
        if (! static::enabled()) {
            return null;
        }

        $session = Redis::connection('live')->get(static::key($member).':session');

        return is_null($session) ? null : static::ticket($member, $session, 'watch');
    }

    /** @return array{ticket: string, url: string} */
    protected static function ticket(Member $member, string $session, string $role): array
    {
        $ticket = bin2hex(random_bytes(32));
        Redis::connection('live')->setex("gimhub:live:ticket:{$ticket}", 10, json_encode([
            'role' => $role,
            'group' => $member->group_id,
            'member' => $member->id,
            'session' => $session,
        ], JSON_THROW_ON_ERROR));

        return ['ticket' => $ticket, 'url' => config('services.live.url')];
    }
}
