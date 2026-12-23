<?php

namespace App\Http\Controllers;

use App\Domain\LiveView;
use App\Models\Member;
use Illuminate\Http\JsonResponse;

class LiveController extends Controller
{
    public function check(): JsonResponse
    {
        $validated = request()->validate(['name' => ['required', 'string']]);
        $member = request()->attributes->get('group')->members()
            ->where('name', '=', $validated['name'])
            ->where('name', '!=', Member::SHARED_MEMBER)
            ->firstOrFail();

        return response()->json(LiveView::check($member));
    }

    public function watch(): JsonResponse
    {
        $member = request()->attributes->get('group')->members()
            ->where('id', '=', request()->route('member'))
            ->where('name', '!=', Member::SHARED_MEMBER)
            ->firstOrFail();

        $ticket = LiveView::watch($member);
        abort_if(is_null($ticket), 404);

        return response()->json($ticket);
    }
}
