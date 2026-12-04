<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;

return new class extends Migration
{
    public function up(): void
    {
        $catalogue = File::json(resource_path('assets/data/item_data.json'), JSON_THROW_ON_ERROR);

        DB::table('groups')->select('id')->whereExists(function ($query): void {
            $query->selectRaw('1')->from('group_wanted_items')->whereColumn('group_id', 'groups.id')->whereNull('category_id')->whereNull('priority');
        })->chunkById(500, function ($groups) use ($catalogue): void {
            foreach ($groups as $group) {
                $items = DB::table('group_wanted_items')->where('group_id', $group->id)->whereNull('category_id');
                $priority = $items->max('priority') ?? 0;
                $goals = $items->whereNull('priority')->orderBy('id')->get(['id', 'item_id'])
                    ->sortBy(fn (object $goal): string => $catalogue[$goal->item_id]['name'] ?? "Item {$goal->item_id}", SORT_STRING | SORT_FLAG_CASE);

                foreach ($goals as $goal) {
                    DB::table('group_wanted_items')->where('id', $goal->id)->update(['priority' => ++$priority]);
                }
            }
        });
    }
};
