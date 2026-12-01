<?php

namespace App\Http\Controllers;

use App\Models\StorageChange;
use Illuminate\Http\JsonResponse;

class GroupStorageLogController extends Controller
{
    public function index(): JsonResponse
    {
        $validated = request()->validate([
            'before' => ['sometimes', 'integer', ['min', 1]],
            'after' => ['sometimes', 'integer', ['min', 1], ['prohibits', 'before']],
        ]);
        $groupId = request()->attributes->get('group')->id;
        $query = StorageChange::where('group_id', '=', $groupId)
            ->where('created_at', '>=', now()->subDays(StorageChange::RETENTION_DAYS));

        $pageSize = 15;
        $olderCursor = null;

        if (isset($validated['after'])) {
            $entries = $query->where('id', '>', $validated['after'])
                ->orderBy('id')->limit($pageSize)->get()->reverse()->values();
        } else {
            if (isset($validated['before'])) {
                $query->where('id', '<', $validated['before']);
            }

            $entries = $query->orderByDesc('id')->limit($pageSize + 1)->get();
            $olderCursor = $entries->count() > $pageSize ? $entries[$pageSize - 1]->id : null;
            $entries = $entries->take($pageSize);
        }

        return response()->json([
            'entries' => $entries->map(fn (StorageChange $entry): array => [
                'id' => $entry->id,
                'recorded_at' => $entry->created_at->toISOString(),
                'synced_by' => $entry->synced_by,
                'changes' => $entry->changes,
            ])->all(),
            'older_cursor' => $olderCursor,
        ]);
    }
}
