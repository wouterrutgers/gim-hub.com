<?php

namespace App\Http\Controllers;

use App\Models\Member;
use App\Models\MemberActivityVisit;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

class MemberActivityVisitController extends Controller
{
    public function store(): JsonResponse
    {
        $validated = request()->validate(['ended_at' => ['sometimes', ['integer', 'strict']]]);

        return DB::transaction(function () use ($validated): JsonResponse {
            $member = $this->member();
            $visit = MemberActivityVisit::select(['member_id', 'visited_at', 'skills', 'boss_counts', 'ended_at', 'seen', 'dismissed'])
                ->firstOrNew(['member_id' => $member->id]);
            $visit->record($member);

            return $this->response($visit, $validated['ended_at'] ?? null);
        });
    }

    public function update(): JsonResponse
    {
        $validated = request()->validate([
            'ended_at' => ['required', ['integer', 'strict']],
            'action' => ['required', ['in', 'seen', 'dismiss']],
        ]);

        return DB::transaction(function () use ($validated): JsonResponse {
            $visit = MemberActivityVisit::find($this->member()->id, ['member_id', 'ended_at', 'seen', 'dismissed']);

            if ($visit?->ended_at === $validated['ended_at']) {
                $visit->update([
                    'seen' => true,
                    'dismissed' => $visit->dismissed || $validated['action'] === 'dismiss',
                ]);
            }

            return $this->response($visit, $validated['ended_at']);
        });
    }

    protected function member(): Member
    {
        return request()->attributes->get('group')->members()
            ->whereKey(request()->route('member'))->where('name', '!=', Member::SHARED_MEMBER)
            ->lockForUpdate()->firstOrFail();
    }

    protected function response(?MemberActivityVisit $visit, ?int $knownEnd = null): JsonResponse
    {
        if (is_null($visit?->ended_at)) {
            return response()->json(['recap' => null]);
        }

        $recap = ['ended_at' => $visit->ended_at, 'seen' => $visit->seen, 'dismissed' => $visit->dismissed];

        if ($knownEnd !== $visit->ended_at) {
            $recap += $visit->recap ?? MemberActivityVisit::whereKey($visit->member_id)->valueOrFail('recap');
        }

        return response()->json(['recap' => $recap]);
    }
}
