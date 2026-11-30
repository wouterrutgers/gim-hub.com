<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('group_wanted_items', function (Blueprint $table): void {
            $table->string('category', 40)->nullable();
            $table->unsignedInteger('priority')->nullable();
        });
    }
};
