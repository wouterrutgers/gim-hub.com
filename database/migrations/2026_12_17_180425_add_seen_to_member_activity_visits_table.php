<?php

use App\Models\MemberActivityVisit;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('member_activity_visits', function (Blueprint $table): void {
            $table->boolean('seen')->default(false);
        });

        MemberActivityVisit::where('dismissed', '=', value: true)->update(['seen' => true]);
    }
};
