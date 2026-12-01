import { unstable_cache } from "next/cache";
import { createAdminClient } from "@/lib/supabase/admin";
import { userStoreListTag } from "./cache";

const ACTIVE_STORE_COLUMNS = "id,platform,store_name,logo_url,image,mcp_url,is_active,connection_status,connection_error,connected_at,created_at,chariow_store_id,chariow_api_key_encrypted";

/** Call only after requireUser; the user ID is part of the cache key and the database predicate. */
export function getCachedActiveStores(userId: string) {
  const load = unstable_cache(async () => {
    const { data, error } = await createAdminClient()
      .from("stores")
      .select(ACTIVE_STORE_COLUMNS)
      .eq("user_id", userId)
      .eq("is_active", true)
      .order("created_at", { ascending: false });
    if (error) throw new Error("Impossible de charger les boutiques");
    return (data ?? []).map((store: Record<string, unknown>) => {
      const { chariow_api_key_encrypted: encryptedKey, ...safeStore } = store;
      const chariowStoreId = typeof safeStore.chariow_store_id === "string" && /^store_[A-Za-z0-9_-]{2,96}$/.test(safeStore.chariow_store_id)
        ? safeStore.chariow_store_id
        : null;
      return {
        ...safeStore,
        chariow_store_id: chariowStoreId,
        has_api_key: safeStore.platform === "chariow" && typeof encryptedKey === "string" && encryptedKey.length > 0,
      };
    });
  }, ["active-stores-v2", userId], {
    revalidate: 60,
    tags: [userStoreListTag(userId)],
  });
  return load();
}
