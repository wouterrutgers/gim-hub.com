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
        return $this->recap();
    }

    public function update(): JsonResponse
    {
        $validated = request()->validate(['read_at' => ['required', ['integer', 'strict']]]);

        return $this->recap($validated['read_at']);
    }

    protected function recap(?int $readAt = null): JsonResponse
    {
        return DB::transaction(function () use ($readAt): JsonResponse {
            $member = request()->attributes->get('group')->members()
                ->whereKey(request()->route('member'))->where('name', '!=', Member::SHARED_MEMBER)
                ->lockForUpdate()->firstOrFail();
            $visit = MemberActivityVisit::firstOrNew(['member_id' => $member->id]);

            return response()->json(['recap' => $visit->recap($member, $readAt)]);
        });
    }
}
