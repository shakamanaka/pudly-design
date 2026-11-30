<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ensureImageBank, resolveBankImage } from '../image-bank';

const props = defineProps<{ assetId: string; name: string; fit: 'cover' | 'contain' | 'fill' }>();
void ensureImageBank();
const failed = ref(false);
const image = computed(() => resolveBankImage(props.assetId));
watch(() => props.assetId, () => { failed.value = false; });
const label = computed(() => image.value?.alt ?? (props.name || 'Image'));
</script>

<template>
  <img
    v-if="image && !failed"
    class="bank-image"
    :src="image.url"
    :alt="label"
    :style="{ objectFit: fit }"
    loading="eager"
    decoding="async"
    draggable="false"
    @error="failed = true"
  >
  <div
    v-else
    class="bank-image bank-image--placeholder"
    data-testid="image-placeholder"
    role="img"
    :aria-label="`${label} (image unavailable)`"
  >
    <span aria-hidden="true">▧</span>
    <span>{{ name || 'Image' }} · image unavailable</span>
  </div>
</template>

<style scoped>
.bank-image {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 0;
  max-width: 100%;
  border-radius: inherit;
}
.bank-image--placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 40px;
  color: #747985;
  background: linear-gradient(135deg, #eceef2, #f8f9fb);
  font-size: 12px;
}
</style>
