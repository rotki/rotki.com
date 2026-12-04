<script setup lang="ts">
import { RuiSkeletonLoader } from '@rotki/ui-library/components';
</script>

<template>
  <div class="rounded-lg border border-default p-5 md:p-7 flex flex-col gap-7">
    <!-- Mirrors ActiveSubscriptionCard: each skeleton sits in a box of its text's line height, and the
         buttons have the real buttons' widths so they wrap the same way on narrow screens. -->
    <div class="min-w-0 flex flex-col gap-6">
      <div class="flex flex-wrap items-center gap-3">
        <div class="h-8 flex items-center">
          <RuiSkeletonLoader class="h-7 w-48" />
        </div>
        <RuiSkeletonLoader
          class="h-6 w-16"
          rounded="full"
        />
      </div>
      <div class="flex flex-wrap gap-x-12 gap-y-5">
        <div
          v-for="i in 2"
          :key="i"
        >
          <div class="h-4 flex items-center">
            <RuiSkeletonLoader class="h-3 w-24" />
          </div>
          <div class="mt-1 h-8 flex items-center">
            <RuiSkeletonLoader class="h-7 w-28" />
          </div>
          <div class="mt-0.5 h-5 flex items-center">
            <RuiSkeletonLoader class="h-3.5 w-36" />
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <RuiSkeletonLoader class="h-9 w-36" />
        <RuiSkeletonLoader class="h-9 w-46" />
        <RuiSkeletonLoader class="h-9 w-28" />
      </div>
    </div>
    <div class="rounded-lg bg-rui-grey-50 dark:bg-rui-grey-900 p-5">
      <div class="h-4 flex items-center">
        <RuiSkeletonLoader class="h-3.5 w-36" />
      </div>
      <!-- The limits grid of PlanLimitsList, then its Show more button -->
      <div class="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">
        <div
          v-for="i in 4"
          :key="i"
        >
          <div class="h-5 flex items-center">
            <RuiSkeletonLoader class="h-3.5 w-32" />
          </div>
          <div class="mt-0.5 h-5 flex items-center">
            <RuiSkeletonLoader class="h-4 w-40" />
          </div>
        </div>
      </div>
      <RuiSkeletonLoader class="mt-2 h-7 w-24" />
    </div>
  </div>
</template>
