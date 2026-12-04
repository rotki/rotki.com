<script setup lang="ts">
import type { DataTableColumn } from '@rotki/ui-library';
import type { UserDevice } from '~/types/account';
import { RuiButton, RuiDataTable, RuiIcon, RuiSkeletonLoader, RuiTooltip } from '@rotki/ui-library/components';
import { createReusableTemplate } from '@vueuse/core';
import { get, set } from '@vueuse/shared';
import { storeToRefs } from 'pinia';
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import AccountSection from '~/components/account/home/AccountSection.vue';
import DeleteDeviceDialog from '~/components/account/home/DeleteDeviceDialog.vue';
import RenameDeviceDialog from '~/components/account/home/RenameDeviceDialog.vue';
import TimeAgo from '~/components/common/TimeAgo.vue';
import { useUserDevices } from '~/composables/account/use-user-devices';
import { useAccountTable } from '~/composables/use-account-table';
import { useMainStore } from '~/store';

const { t } = useI18n({ useScope: 'global' });

const deviceToDelete = ref<UserDevice>();
const deviceToRename = ref<UserDevice>();
const deleteLoading = ref<boolean>(false);
const renameLoading = ref<boolean>(false);

const { account } = storeToRefs(useMainStore());
const { loading, userDevices } = useUserDevices();

/**
 * Premium accounts nearly always have a device or two, so their first load shows two skeleton rows in
 * the real table instead of the table's tall loading row. Other accounts have none and keep the loading
 * row, which is close to the empty state's height.
 */
const showPlaceholderRows = computed<boolean>(() => get(loading) && get(userDevices).length === 0 && (get(account)?.canUsePremium ?? false));

const placeholderRows: UserDevice[] = [-1, -2].map(id => ({
  createdAt: '',
  id,
  label: '',
  lastSeenAt: '',
  platform: '',
  uniqueId: '',
  user: '',
}));

const rows = computed<UserDevice[]>(() => (get(showPlaceholderRows) ? placeholderRows : get(userDevices)));
const { modelPagination, tableProps } = useAccountTable(rows);

const headers = computed<DataTableColumn<UserDevice>[]>(() => [{
  label: t('account.devices.headers.label'),
  key: 'label',
  cellClass: 'font-medium',
}, {
  label: t('account.devices.headers.platform'),
  key: 'platform',
}, {
  label: t('account.devices.headers.last_seen'),
  key: 'lastSeenAt',
}, {
  label: t('common.actions'),
  key: 'actions',
  align: 'end',
}]);

interface PlatformDisplay {
  icon?: string;
  image?: string;
  label: string;
}

const platformMapping: Record<string, PlatformDisplay> = {
  linux: { image: '/img/linux.svg', label: 'Linux' },
  darwin: { icon: 'lu-os-apple', label: 'macOS' },
  windows: { icon: 'lu-os-windows', label: 'Windows' },
  docker: { image: '/img/docker.svg', label: 'Docker' },
  kubernetes: { image: '/img/kubernetes.svg', label: 'Kubernetes' },
};

function getPlatformDisplay(platform: string): PlatformDisplay {
  return platformMapping[platform.toLowerCase()] || { label: platform };
}

const [DefinePlatformDisplay, ReusablePlatformDisplay] = createReusableTemplate<{ platform: PlatformDisplay }>();

const isLoading = computed<boolean>(() => get(loading) || get(deleteLoading) || get(renameLoading));

function showDeleteDialog(device: UserDevice): void {
  set(deviceToDelete, device);
}

function showRenameDialog(device: UserDevice): void {
  set(deviceToRename, { ...device });
}
</script>

<template>
  <AccountSection
    :title="t('account.devices.title')"
    :description="t('account.devices.description')"
  >
    <DefinePlatformDisplay #default="{ platform }">
      <div class="flex items-center gap-2">
        <RuiIcon
          v-if="platform.icon"
          :name="platform.icon"
          size="20"
        />
        <img
          v-else-if="platform.image"
          :src="platform.image"
          :alt="platform.label"
          class="size-5 filter brightness-0"
          width="20"
          height="20"
        />
        <span>{{ platform.label }}</span>
      </div>
    </DefinePlatformDisplay>
    <RuiDataTable
      v-model:pagination="modelPagination"
      v-bind="tableProps"
      :cols="headers"
      :loading="loading && !showPlaceholderRows"
      :empty="{ label: t('account.devices.no_devices_found'), description: t('account.devices.no_devices_hint') }"
      :rows="rows"
      row-attr="id"
    >
      <template #item.platform="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-20"
        />
        <ReusablePlatformDisplay
          v-else
          :platform="getPlatformDisplay(row.platform)"
        />
      </template>
      <template #item.label="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-28"
        />
        <span
          v-else
          class="block max-w-80 truncate"
          :title="row.label"
        >
          {{ row.label }}
        </span>
      </template>
      <template #item.lastSeenAt="{ row }">
        <RuiSkeletonLoader
          v-if="showPlaceholderRows"
          class="h-5 w-24"
        />
        <TimeAgo
          v-else
          :date="row.lastSeenAt"
        />
      </template>
      <template #item.actions="{ row }">
        <div
          v-if="showPlaceholderRows"
          class="flex justify-end gap-1"
        >
          <RuiSkeletonLoader class="size-8" />
          <RuiSkeletonLoader class="size-8" />
        </div>
        <div
          v-else
          class="flex justify-end gap-1"
        >
          <RuiTooltip :open-delay="300">
            <template #activator>
              <RuiButton
                variant="text"
                icon
                size="sm"
                :aria-label="t('account.devices.rename_device', { label: row.label })"
                :disabled="isLoading"
                @click="showRenameDialog(row)"
              >
                <RuiIcon
                  name="lu-pencil"
                  size="16"
                />
              </RuiButton>
            </template>
            {{ t('actions.rename') }}
          </RuiTooltip>
          <RuiTooltip :open-delay="300">
            <template #activator>
              <RuiButton
                variant="text"
                icon
                size="sm"
                color="error"
                :aria-label="t('account.devices.delete_device', { label: row.label })"
                :disabled="isLoading"
                @click="showDeleteDialog(row)"
              >
                <RuiIcon
                  name="lu-trash-2"
                  size="16"
                />
              </RuiButton>
            </template>
            {{ t('actions.delete') }}
          </RuiTooltip>
        </div>
      </template>
    </RuiDataTable>

    <DeleteDeviceDialog
      v-model="deviceToDelete"
      v-model:loading="deleteLoading"
    />

    <RenameDeviceDialog
      v-model="deviceToRename"
      v-model:loading="renameLoading"
    />
  </AccountSection>
</template>
