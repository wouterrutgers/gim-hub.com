<?php

use App\Models\MemberActivityVisit;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        MemberActivityVisit::query()->delete();

        Schema::table('member_activity_visits', function (Blueprint $table): void {
            $table->renameColumn('visited_at', 'read_at');
            $table->renameColumn('boss_counts', 'session_counts');
            $table->dropColumn(['ended_at', 'seen', 'dismissed', 'recap']);
        });
    }
};
