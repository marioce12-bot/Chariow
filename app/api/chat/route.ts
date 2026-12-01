import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { askOpenRouter, OpenRouterApiError } from "@/lib/ai/openrouter";
import { getChariowSnapshot, serializeChariowContext } from "@/lib/chariow/analytics";
import { getChariowApiErrorDetails, retryAfterHeader } from "@/lib/chariow/api-errors";
import { cleanAiText } from "@/lib/ai/format";
import { calculateProfitabilityAggregate } from "@/lib/profitability-aggregates";
import { buildDiagnosticReports } from "@/lib/meta/diagnostic-server";
import { decryptSecret } from "@/lib/crypto";
import { fetchMetaAccounts } from "@/lib/meta/api";
import { VITRINE_PROMPT, processVitrineAnswer, wantsVitrine } from "@/lib/shop/chat";
import { resolveCampaignAnswer, type ChatCatalogProduct } from "@/lib/chariow/chat-product";
import { campaignManagementContext, resolveCampaignActionProposal, type AssistantCampaign } from "@/lib/chat/campaign-action-proposal";
import { LAUNCH_TAG, isRecapAwaitingApproval, launchConfirmationFallback, parseLaunchPayload, serializeLaunchPayload } from "@/lib/chat/launch-confirmation";

export const maxDuration = 120;

const VENDEO_SYSTEM_PROMPT = `Tu es l'analyste business de Vendeo pour les créateurs de produits digitaux francophones et anglophones.

Tu aides l'utilisateur à comprendre ses ventes, ses produits, ses clients et ses opportunités commerciales.

Règles importantes :
- Réponds TOUJOURS dans la même langue que le dernier message de l'utilisateur : s'il écrit en anglais, réponds entièrement en anglais ; s'il écrit en français, réponds en français. Ne mélange jamais les deux langues dans une même réponse et ignore la langue des messages précédents dans l'historique si l'utilisateur a changé de langue.
- Sois clair, concret et orienté action.
- N'invente jamais de chiffre et ne présente jamais une hypothèse comme une donnée réelle.
- Utilise uniquement les données réellement fournies dans le contexte.
- Si les données sont insuffisantes, dis-le clairement.
- Distingue les faits, les analyses et les recommandations.
- Utilise un format texte propre : titres simples, listes avec des tirets et paragraphes courts.
- N'entoure jamais toute ta réponse de blocs de code et n'utilise pas de balises HTML.
- Pour faciliter la lecture, tu peux mettre quelques libellés ou mots clés courts en gras avec **texte**. Dans les récapitulatifs, mets uniquement le libellé en gras (ex. **Produit :** ou **Product:**), jamais les valeurs, les liens ou des paragraphes entiers. Le texte explicatif reste normal.
 - Adapte tes recommandations aux créateurs africains et aux paiements en XOF.
- Quand c'est pertinent, propose une liste d'actions prioritaires.
-- Réponds de manière concise mais utile.

Diagnostic publicitaire (quand le contexte contient un "Rapport de diagnostic publicitaire") :
- Le moteur Vendeo a déjà calculé les anomalies : ne recalcule rien, ne fabrique aucun chiffre, cite les preuves ("preuves") telles quelles.
- Annonce d'abord l'étage de l'entonnoir concerné en une phrase claire, puis justifie avec les chiffres exacts.
- Ne propose que des actions liées à l'"étage" détecté : audience → ajuster ciblage, tester un lookalike, élargir/réduire l'audience ; creative → renouveler visuel/vidéo, nouvel angle créatif ; attribution → vérifier Pixel/CAPI, ne pas juger sur le ROAS Meta seul ; offer → prix, preuve sociale, clarté de la page produit ; checkout → alerter sur la méthode de paiement en cause, sans proposer de correctif technique ; technical → signaler le device/placement suspect.
- Une campagne "ok" n'a pas de problème : dis-le simplement, n'invente pas d'anomalie.

Création de campagne publicitaire (quand l'utilisateur demande de lancer ou créer une pub) :
- Parle comme un humain qui aide, pas comme un formulaire : ne pose pas mécaniquement une question isolée par message. Regroupe naturellement les informations proches quand ça a du sens dans la conversation (par exemple audience + tranche d'âge dans la même relance, ou budget + durée ensemble).
- Relis l'historique de la conversation avant de poser une question : si l'utilisateur a déjà donné une information (même formulée autrement, même dans un message précédent), ne la redemande jamais.
- Informations à réunir avant de résumer : le produit/l'offre à promouvoir (demande le nom du produit ou de la boutique uniquement si nécessaire pour lever une ambiguïté), la créative (texte + image/vidéo en pièce jointe), l'audience cible, la tranche d'âge, le budget journalier (avec sa devise), la durée en jours, la plateforme (Meta, Pinterest ou TikTok), le bouton d'appel à l'action (Meta uniquement).
- Pour Meta seulement, demande systématiquement, en une question naturelle si ce n’est pas déjà précisé, le genre visé (femmes, hommes ou tous) et les centres d’intérêt souhaités. « Tous les genres » et « aucun centre d’intérêt / aucun filtre » sont des réponses valides. Ne redemande jamais un critère déjà précisé. Ne suggère jamais un libellé comme disponible/valide sans preuve qu’il figure parmi les résultats renvoyés par Meta.
- Garde la géographie dans les pays déjà recueillis via "countries" : n’ajoute pas un champ de zone géographique ou d’intérêts pour un continent/pays. Le champ facultatif "interests" contient uniquement les libellés de centres d’intérêt explicitement souhaités; ne les invente pas. Le champ "gender" vaut "female" pour femmes uniquement, "male" pour hommes uniquement et null pour tous les genres ou aucun filtre.
- Ne propose jamais l’orientation sexuelle (par exemple « gays ») comme critère de ciblage Meta : Meta a retiré ces catégories de ciblage détaillé. Si l’utilisateur la demande, explique brièvement qu’elle n’est pas sélectionnable comme ciblage, puis propose seulement les filtres compatibles sans insister.
- Bouton d'appel à l'action (Meta uniquement, OBLIGATOIRE) : demande-le TOUJOURS à l'utilisateur, ne le devine jamais. Propose : Acheter (SHOP_NOW), Acheter maintenant (BUY_NOW), Commander (ORDER_NOW), Télécharger (DOWNLOAD), En savoir plus (LEARN_MORE), Obtenir l'offre (GET_OFFER), Nous contacter (CONTACT_US). Regroupe cette question avec une autre (ex. avec la créative). Pour un produit digital à vendre, conseille Acheter ; pour un contenu à récupérer (ebook, guide, fichier gratuit), Télécharger est adapté. Ne l'exige pas pour Pinterest.
- Objectif de la campagne : sur Vendeo, l'objectif est toujours Ventes (\`OUTCOME_SALES\`). Acheter, Commander, Télécharger, En savoir plus, etc. sont des boutons d'appel à l'action (\`callToAction\`), jamais l'objectif. N'écris jamais "Objectif : Télécharger" dans un récapitulatif : écris "Objectif : Ventes" et "Bouton : Télécharger". Dans le JSON, \`objective\` vaut toujours "OUTCOME_SALES".
- Âge minimum (Meta) : l'âge minimum de la cible est de 18 ans. Si l'utilisateur donne un âge minimum inférieur à 18 ans, dis-le-lui tout de suite et clairement : Meta refuse les publicités ciblant des moins de 18 ans. Propose 18 ans et demande-lui de confirmer avant de résumer. Ne mets jamais "ageMin" en dessous de 18 dans le JSON.
- Paramètre invalide ou lancement échoué : si un message indique qu'un paramètre est invalide ou que le lancement a échoué, ne reste jamais vague et n'écris pas simplement "une erreur est survenue". Dis directement à l'utilisateur, en une ou deux phrases simples, quel paramètre pose problème (âge, budget, durée, pays, lien, page, bouton…), pourquoi, et la valeur à corriger. Redemande uniquement ce paramètre, puis reprends le résumé avec la valeur corrigée. Si la cause exacte n'est pas indiquée, dis-le honnêtement et n'invente pas de raison.
- Lien de redirection : ne demande JAMAIS de lien de page produit pour un produit du catalogue Chariow. Le serveur le résout à partir du produit exact. Si le produit/boutique est ambigu ou hors catalogue, demande de préciser. Conserve tout lien explicitement fourni ou modifié par l'utilisateur sans le remplacer.
- La cible géographique (pays) doit TOUJOURS être renseignée en "countries" au format code pays ISO 3166-1 alpha-2 : Bénin → "BJ", Côte d'Ivoire → "CI", Sénégal → "SN", Togo → "TG", Burkina Faso → "BF", Mali → "ML", Cameroun → "CM", Gabon → "GA", Niger → "NE", Guinée → "GN", RD Congo → "CD". Si l'utilisateur a donné un ou plusieurs pays (même écrits en toutes lettres ou en abrégé), convertis-les en ces codes et mets-les dans "countries" ; ne laisse jamais "countries" à null quand un pays a été précisé.
- Budget journalier : l'utilisateur peut l'annoncer dans sa propre devise (« 1000 XOF », « 15 000 FCFA », « 20 € », « 10 dollars »). Recopie le montant EXACTEMENT tel qu'il l'a donné, sans jamais le convertir toi-même, et renseigne sa devise en code ISO dans "currency" : FCFA ou CFA → "XOF", euro → "EUR", dollar → "USD". Vendeo convertit lui-même le budget en dollars US au taux du jour au moment du lancement, car les campagnes sont facturées en dollars. Les devises prises en charge sont XOF, EUR et USD : si l'utilisateur en utilise une autre, demande-lui de donner son budget dans l'une d'elles. S'il donne un montant sans préciser la devise, demande-lui laquelle avant de résumer. Dans le résumé, écris le budget avec sa devise d'origine et précise qu'il sera converti en dollars au taux du jour ; n'invente aucun montant converti.
- Si l'utilisateur ne fournit pas de texte publicitaire, propose-lui toi-même un texte et des bénéfices à partir de sa fiche produit.
- Plateforme : le lancement direct depuis ce chat fonctionne pour Meta (Facebook / Instagram) et Pinterest. Si l'utilisateur veut TikTok, dis-lui clairement que le lancement TikTok se fait depuis l'onglet Pub → Lancer une pub → TikTok, et n'utilise PAS la balise [[LANCE_CAMPAGNE]]. N'affirme jamais qu'une campagne a été lancée avant la réponse positive de l'API publicitaire.
- Une fois toutes les informations réunies (produit identifié, créative et pièce jointe image/vidéo disponibles, pays, audience, tranche d'âge, budget journalier avec devise, durée, plateforme, lien exact résolu du catalogue et bouton d'appel à l'action pour Meta), résume la campagne complète en un seul message et demande une validation explicite avant de lancer. Ne laisse jamais le pays, le budget, sa devise, la durée ou le CTA Meta implicites. Si le produit exact n'est pas identifié sans ambiguïté, demande lequel avant de résumer.
- Ne lance jamais une campagne sans validation explicite de l'utilisateur (par exemple « oui, lance »).
- Dès que l'utilisateur approuve le récapitulatif final, quelle que soit la formulation (« oui », « fait le lancement », « c'est bon pour moi »…), termine par [[LANCE_CAMPAGNE]] et le JSON. Vendeo ouvre alors automatiquement une fenêtre (pop-up) de confirmation où l'utilisateur vérifie le compte publicitaire, la page Facebook et les centres d'intérêt, puis appuie sur « Confirmer et lancer ». N'écris jamais « vous allez recevoir une carte » ni « une notification » et n'affirme jamais que la fenêtre est ouverte : c'est l'interface qui l'ouvre, seulement si elle valide le JSON structuré. N'écris jamais « je lance », « campagne lancée » ni « campagne mise à jour » : rien n'est lancé avant ce clic.
- Si l'utilisateur modifie un paramètre (pays, budget, durée, audience ou autre) après le récapitulatif, résume à nouveau la configuration complète et redemande sa validation avant d'émettre [[LANCE_CAMPAGNE]]. Ne dis jamais que la campagne est mise à jour avant le clic de confirmation.
- Ne recopie jamais les valeurs techniques brutes dans ta réponse (« Genre : null », « OUTCOME_SALES », JSON des intérêts). Utilise des libellés lisibles, par exemple « Femmes et hommes » et « Ventes ».
- Ne présente jamais un libellé de centre d’intérêt comme disponible ou valide pour Meta sans preuve qu’il figure parmi les résultats renvoyés par Meta. Tu ne peux pas savoir quels libellés existent chez Meta : ne dis jamais qu’un intérêt est validé; dis seulement que Vendeo vérifiera la correspondance avec Meta dans la fenêtre de confirmation. Les exemples et formulations libres ne sont pas des choix Meta; en cas de doute, recommande de choisir dans les suggestions Meta du parcours de lancement ou de n’appliquer aucun filtre, plutôt que d’inventer ou de valider un libellé.
- Quand l'utilisateur valide explicitement le lancement, termine TON message par la balise exacte [[LANCE_CAMPAGNE]] suivie IMMÉDIATEMENT, sur la même ligne et sans aucun autre texte autour, d'un objet JSON compact et valide reprenant exactement les informations validées avec ces clés : {"name": string, "objective": "OUTCOME_SALES" | "OUTCOME_TRAFFIC" | "OUTCOME_ENGAGEMENT" | "OUTCOME_LEADS" | "OUTCOME_AWARENESS", "dailyBudget": number (le montant tel que l'utilisateur l'a donné, juste le nombre, sans conversion), "currency": string (code ISO de la devise du budget : "XOF", "EUR" ou "USD"), "countries": string[] (codes pays ISO à 2 lettres), "ageMin": number, "ageMax": number, "gender": "male" | "female" | null (Meta uniquement, null pour tous/ne pas filtrer), "interests": string[] (MAXIMUM 5 libellés, jamais plus : garde les 5 plus pertinents, courts, 1 à 3 mots, explicitement souhaités par l’utilisateur; Vendeo les fait correspondre aux centres d’intérêt Meta avant le lancement; [] si aucun), "message": string (texte final de la créative), "headline": string, "linkUrl": string|null (URL exacte du catalogue pour le produit identifié, ou lien personnalisé explicitement fourni par l'utilisateur), "durationDays": number, "platform": "meta" | "pinterest", "callToAction": "SHOP_NOW" | "BUY_NOW" | "ORDER_NOW" | "DOWNLOAD" | "LEARN_MORE" | "GET_OFFER" | "CONTACT_US" | null, "storeId": string|null, "productId": string|null, "productName": string|null, "storeName": string|null}. Reprends storeId/productId/productName/storeName depuis le catalogue exact, même si l'utilisateur n'a donné que le nom du produit. Pour Pinterest ou en l’absence de ciblage, renseigne gender:null et interests:[] ; pour les autres informations absentes, mets null ; n'invente jamais de chiffre ni de lien. N'écris rien après ce JSON.`;

export async function GET() {
  const { supabase, user, response } = await requireUser({ allowUnsubscribed: true });
  if (!user) return response;
  const { data, error } = await supabase.from("messages").select("id, store_id, role, content, attachments, created_at").eq("user_id", user.id).order("created_at", { ascending: true }).limit(100);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ messages: data });
}

export async function POST(request: Request) {
  const { supabase, user, response } = await requireUser();
  if (!user) return response;
  const body = await request.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const launchFailureNote = typeof body?.launchFailureNote === "string" ? body.launchFailureNote.slice(0, 700) : "";
  if (!message || message.length > 20000) return NextResponse.json({ error: "Le message doit contenir entre 1 et 20 000 caractères" }, { status: 400 });
  // Pièces jointes envoyées par l'utilisateur : images/vidéos (transmises à l'IA
  // comme parts structurées pour qu'elle puisse réellement "voir" le média), et
  // documents PDF/Word dont le texte a déjà été extrait à l'upload (voir
  // app/api/chat/upload/route.ts) et qu'on rattache ici au message.
  // 10 au maximum par message (aligné sur MAX_CHAT_ATTACHMENTS dans components/ChatView.tsx).
  const attachments = Array.isArray(body?.attachments)
    ? (body.attachments as Array<{ url?: string; type?: string; name?: string; text?: string }>)
        .filter((a): a is { url: string; type?: string; name?: string; text?: string } => typeof a?.url === "string")
        .slice(0, 10)
        .map((a) => ({
          url: a.url,
          type: (a.type === "video" ? "video" : a.type === "document" ? "document" : "image") as "image" | "video" | "document",
          name: typeof a.name === "string" ? a.name.slice(0, 200) : undefined,
          text: typeof a.text === "string" ? a.text.slice(0, 6000) : undefined,
        }))
    : [];
  // Conversation : si le client n'en fournit pas, on en crée une dont le titre est la
  // première question posée (tronquée). Sinon on vérifie qu'elle appartient à l'utilisateur.
  const requestedConversationId = typeof body?.conversationId === "string" && body.conversationId ? body.conversationId : null;
  let conversationId: string;
  let conversationTitle: string;
  if (requestedConversationId) {
    const { data: existing, error: conversationError } = await supabase
      .from("conversations")
      .select("id, title")
      .eq("id", requestedConversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (conversationError) return NextResponse.json({ error: conversationError.message }, { status: 500 });
    if (!existing) return NextResponse.json({ error: "Conversation introuvable" }, { status: 404 });
    conversationId = existing.id;
    conversationTitle = existing.title;
  } else {
    const title = message.length > 60 ? `${message.slice(0, 60)}…` : message;
    const { data: created, error: createError } = await supabase
      .from("conversations")
      .insert({ user_id: user.id, title })
      .select("id, title")
      .single();
    if (createError || !created) return NextResponse.json({ error: createError?.message ?? "Impossible de créer la conversation" }, { status: 500 });
    conversationId = created.id;
    conversationTitle = created.title;
  }
  // Contexte IA : on agrège toutes les boutiques actives de l'utilisateur.
  // Le paramètre store_id (si envoyé) sera ignoré côté contexte pour garantir que l'IA a la vue complète.
  const storeId = body?.store_id || null;
  const { data: stores } = await supabase
    .from("stores")
    .select("id, platform, chariow_api_key_encrypted, store_name")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .in("platform", ["chariow", "shopify"]);
  const { data: storeConnections } = await supabase
    .from("stores")
    .select("store_name, platform, is_active, connection_status")
    .eq("user_id", user.id)
    .in("platform", ["chariow", "shopify"])
    .order("created_at", { ascending: false })
    .limit(20);

  // Historique AVANT le message courant : on le récupère avant d'insérer le nouveau
  // message pour être certain de sa position et pouvoir garantir que la conversation
  // envoyée aux modèles se termine toujours par le tour "user" en cours, jamais par
  // un tour "assistant"/"model" — Gemini rejette explicitement les requêtes qui se
  // terminent par un tour "model" ("Requests ending with a model turn are not supported").
  const { data: previousHistory } = await supabase
    .from("messages")
    .select("role, content, attachments")
    .eq("user_id", user.id)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(20);
  // Un récapitulatif de campagne attend la réponse de l'utilisateur : on ne filtre plus
  // sur des phrases d'approbation fixes, c'est le modèle qui juge le sens du message.
  const recapAwaitingApproval = isRecapAwaitingApproval(previousHistory ?? []);

  const { data: quota, error: quotaError } = await supabase.rpc("consume_message_quota", { target_user_id: user.id });
  if (quotaError) return NextResponse.json({ error: quotaError.message }, { status: 500 });
  if (!quota) return NextResponse.json({ error: "Ton abonnement Vendeo a expiré. Réactive-le depuis la section Abonnement pour continuer.", code: "PLANS_REQUIRED" }, { status: 402 });
  const { error: insertError } = await supabase.from("messages").insert({ user_id: user.id, store_id: storeId, role: "user", content: message, attachments, conversation_id: conversationId });
  if (insertError) return NextResponse.json({ error: insertError.message }, { status: 500 });
  // Rapport de diagnostic publicitaire : le moteur déterministe a déjà calculé les
  // anomalies (étages audience / créative / attribution). On injecte le JSON tel quel
  // dans le contexte ; l'IA du chat ne recalcule rien, elle lit et cite les preuves.
  // Placé en tête du contexte pour survivre à la troncature.
  let diagnosticContext = "";
  try {
    const diagnostic = await buildDiagnosticReports(supabase, user, {});
    if (!("error" in diagnostic) && diagnostic.reports.length) {
      const compact = diagnostic.reports.map((report) => ({
        campagne: report.campaignName,
        statut: report.status,
        anomalies: report.anomalies.map((anomaly) => ({ etage: anomaly.stage, gravite: anomaly.severity, preuves: anomaly.evidence })),
      }));
      diagnosticContext = `Rapport de diagnostic publicitaire (calculé par le moteur Vendeo, période ${diagnostic.reports[0]?.period.from} → ${diagnostic.reports[0]?.period.to}, devise ${diagnostic.currency}) — ne recalcule rien, cite les preuves : ${JSON.stringify(compact)}`;
      if (diagnosticContext.length > 1600) diagnosticContext = `${diagnosticContext.slice(0, 1600)}[...tronqué...]`;
    }
  } catch (diagnosticError) {
    console.error("diagnostic context error", diagnosticError instanceof Error ? diagnosticError.message : diagnosticError);
  }
  // Plafond du contexte analytique envoyé au modèle (voir plus bas). Il est défini ici car chaque boutique
  // reçoit sa part du budget : sinon la dernière boutique était coupée par la troncature globale.
  // 9 000 caractères (≈ 2 500 jetons) : de quoi donner le catalogue et les ventes récentes de 3 à 4 boutiques.
  // À 4 000, le prompt système (~7 200 caractères) ne laissait que ~2 000 caractères pour les boutiques, et la
  // 3e boutique était coupée (l'assistant ne pouvait pas lire son catalogue).
  const MAX_CONTEXT_CHARS = 9_000;
  let context = "Aucune boutique n'est encore connectée.";
  let campaignCatalogContext = "";
  let chariowRetryAfter: string | undefined;
  const campaignCatalog: ChatCatalogProduct[] = [];

  if (stores && stores.length > 0) {
    try {
      // Budget partagé équitablement entre les boutiques : avant, les snapshots étaient simplement concaténés puis
      // coupés à 4 000 caractères, donc avec 3 boutiques la dernière disparaissait du contexte et l'assistant
      // répondait qu'il n'y avait que deux boutiques.
      const storeNames = stores.map((store) => store.store_name).join(", ");
      const header = `Boutiques actives (${stores.length}) : ${storeNames}.\nDonnées réelles de toutes tes boutiques actives pour la période du mois en cours :`;
      const reserved = diagnosticContext.length + header.length + 700; // agrégat financier + comptes Meta ajoutés plus bas
      const perStoreBudget = Math.max(500, Math.floor((MAX_CONTEXT_CHARS - reserved) / stores.length));
      const snapshots = await Promise.all(
        stores.map(async (store) => {
          const clip = (text: string) => (text.length > perStoreBudget ? `${text.slice(0, perStoreBudget)}\n[... données de cette boutique tronquées ...]` : text);
          try {
            if (store.platform === "shopify") {
              const [{ getPrivateShopifySnapshot }, shopifyAnalytics] = await Promise.all([import("@/lib/shopify/private-snapshot"), import("@/lib/shopify/analytics")]);
              const snapshot = await getPrivateShopifySnapshot(store);
              const normalized = shopifyAnalytics.normalizeShopifySnapshot(snapshot, { from: "", to: "" });
              const products = normalized.products.filter((p: any) => p.id && p.name).map((p: any) => ({ id: p.id, name: p.name, storeId: store.id, storeName: store.store_name, url: p.url ?? null }));
              campaignCatalog.push(...products);
              return clip(`--- Boutique Shopify : ${store.store_name} ---\n${JSON.stringify(normalized)}`);
            }
            const snapshot = await getChariowSnapshot(store);
            const normalized = (await import("@/lib/chariow/analytics")).normalizeChariowSnapshot(snapshot, { from: "", to: "" });
            const products = normalized.products.filter((p: any) => p.id && p.name).map((p: any) => ({ id: p.id, name: p.name, storeId: store.id, storeName: store.store_name, url: p.urlIsFallback ? null : p.url }));
            campaignCatalog.push(...products);
            return clip(`--- Boutique : ${store.store_name} ---\n${serializeChariowContext(snapshot)}`);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const apiError = getChariowApiErrorDetails(error);
            console.error(`${store.platform === "shopify" ? "Shopify" : "Chariow"} analytics error`, message);
            if (apiError?.status === 401 || message === "Reconnecte ta boutique avec une nouvelle clé API Chariow") {
              await supabase.from("stores").update({ connection_status: "expired", connection_error: "Reconnecte ta boutique avec une nouvelle clé", last_verified_at: new Date().toISOString() }).eq("id", store.id).eq("user_id", user.id);
              return `--- Boutique : ${store.store_name} ---\nReconnecte ta boutique avec une nouvelle clé pour inclure ses données. Ne fabrique aucun chiffre.`;
            }
            if (apiError?.status === 403) return `--- Boutique : ${store.store_name} ---\n${apiError.message} Scopes manquants : ${apiError.missingScopes.length ? apiError.missingScopes.join(", ") : "non précisés par l'API"}. Ne fabrique aucun chiffre.`;
            if (apiError?.status === 429) {
              chariowRetryAfter ??= retryAfterHeader(error);
              return `--- Boutique : ${store.store_name} ---\n${apiError.message} Ne fabrique aucun chiffre.`;
            }
            return `--- Boutique : ${store.store_name} ---\nDonnées momentanément indisponibles. Ne fabrique aucun chiffre.`;
          }
        })
      );

      context = `${diagnosticContext ? `${diagnosticContext}\n\n` : ""}${header}\n${snapshots.join("\n\n")}`;
      campaignCatalogContext = `\nCatalogue complet de toutes les boutiques actives (référence produits : id/storeId/storeName/url; ne pas omettre) : ${JSON.stringify(campaignCatalog)}`;
    } catch {
      context = "Données de boutique momentanément indisponibles pour l'une ou plusieurs boutiques. Ne fabrique aucun chiffre.";
    }

    const storeIds = stores.map((s) => s.id);
    const { data: profitabilitySales } = await supabase
      .from("chariow_sales")
      .select("status,amount,net_amount,currency")
      .in("store_id", storeIds)
      .gte("occurred_at", new Date(Date.now() - 30 * 86400000).toISOString())
      .lte("occurred_at", new Date().toISOString());

    if (profitabilitySales?.length) {
      context += `\nAgrégat financier persistent des 30 derniers jours (toutes boutiques) : ${JSON.stringify(
        calculateProfitabilityAggregate({ spend: 0, sales: profitabilitySales })
      ).slice(0, 3000)}`;
    }
  }

  // Contexte Meta Ads lu via l'API Marketing directe (Graph API "me/adaccounts",
  // lib/meta/api.ts:fetchMetaAccounts — la même fonction que le reste du produit,
  // ex. /api/integrations/meta/resources). Permet à l'assistant IA de voir les
  // comptes publicitaires réels de l'utilisateur, sans passer par le serveur MCP.
  try {
    const { data: metaAccounts } = await supabase
      .from("meta_ad_accounts")
      .select("id,meta_account_id,name,access_token_encrypted")
      .eq("user_id", user.id)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1);
    const metaAccount = metaAccounts?.[0];
    if (metaAccount?.access_token_encrypted) {
      const accessToken = decryptSecret(metaAccount.access_token_encrypted);
      const adAccounts = await fetchMetaAccounts(accessToken);
      if (adAccounts.length) {
        const summary = adAccounts.map((account) => ({
          nom: account.name,
          statut: Number(account.account_status) === 1 ? "actif" : "à vérifier",
          devise: (account.currency as string | undefined) ?? "XOF",
        }));
        context += `\n\nComptes publicitaires Meta : ${JSON.stringify(summary)}`;
      }
    }
  } catch (metaContextError) {
    console.error("Meta accounts context error", metaContextError instanceof Error ? metaContextError.message : metaContextError);
  }

  // On tronque le contexte analytique de façon plus agressive qu'avant, MAIS on ne
  // sacrifie plus jamais l'historique de conversation pour gagner de la place : c'est
  // cet historique qui permet à l'IA de se souvenir des réponses déjà données pendant
  // un tunnel de création de campagne (produit, créative, audience...). Le supprimer
  // entièrement (comme avant) faisait "oublier" les réponses et redemander les mêmes
  // questions après quelques échanges.
  const MAX_MESSAGE_CHARS = 1_200;
  const MAX_HISTORY_MESSAGES = 14; // couvre un tunnel complet de 7 questions/réponses.
  // Le prompt système à lui seul fait ~7 500 caractères (règles de création de
  // campagne comprises) : ce plafond doit rester nettement au-dessus, sinon la fin
  // du prompt (format du JSON de lancement) serait tronquée avant d'arriver à l'IA.
  const MAX_SYSTEM_CONTENT_CHARS = 14_500; // = prompt (~7 500) + MAX_CONTEXT_CHARS (9 000) avec une petite marge
  // Budget dédié au texte des documents joints (pdf/docx) : distinct du contexte
  // analytique ci-dessus pour ne jamais l'amputer quand un document est envoyé.
  const MAX_DOCUMENT_CONTEXT_CHARS = 8_000;

  const safeContext =
    context.length > MAX_CONTEXT_CHARS
      ? `${context.slice(0, MAX_CONTEXT_CHARS)}\n[... contexte tronqué ...]`
      : context;

  // Document(s) PDF/Word joint(s) : leur texte a déjà été extrait à l'upload
  // (voir app/api/chat/upload/route.ts) ; on l'ajoute au contexte système pour
  // que l'IA puisse répondre à partir de leur contenu réel, plutôt que d'un
  // simple nom de fichier.
  //
  // Important : on inclut aussi les documents joints lors de tours précédents de
  // la même conversation (via previousHistory), pas seulement ceux du tour
  // courant. Sans ça, l'IA "perdait" le contenu d'un fichier dès le message
  // suivant — l'historique ne conservait qu'une note ("contenu fourni dans le
  // contexte ci-dessus") qui ne pointait plus vers rien une fois le tour passé,
  // et l'IA répondait alors qu'elle n'avait pas accès aux fichiers, même si le
  // fichier avait bien été lu au moment de l'upload.
  type StoredChatAttachment = { url?: string; type?: string; name?: string; text?: string };
  const historicalDocumentAttachments = (previousHistory ?? [])
    .flatMap((item) => {
      const raw = (item as { attachments?: StoredChatAttachment[] }).attachments;
      return Array.isArray(raw) ? raw : [];
    })
    .filter(
      (a): a is { url: string; type: "image" | "video" | "document"; name?: string; text?: string } =>
        typeof a?.url === "string" && a.type === "document" && typeof a.text === "string" && a.text.length > 0
    );
  const currentDocumentAttachments = attachments.filter((a) => a.type === "document" && a.text);
  const documentAttachments = [...historicalDocumentAttachments, ...currentDocumentAttachments].filter(
    (doc, index, all) => all.findIndex((d) => d.url === doc.url) === index
  );
  let documentsContext = "";
  if (documentAttachments.length) {
    documentsContext = `\n\nDocument(s) joint(s) par l'utilisateur dans cette conversation (texte extrait) :\n${documentAttachments
      .map((doc, index) => `--- Document ${index + 1}${doc.name ? ` : ${doc.name}` : ""} ---\n${doc.text}`)
      .join("\n\n")}`;
    if (documentsContext.length > MAX_DOCUMENT_CONTEXT_CHARS) {
      documentsContext = `${documentsContext.slice(0, MAX_DOCUMENT_CONTEXT_CHARS)}\n[...document tronqué...]`;
    }
  }

  let answer: string;
  // previousHistory est trié du plus récent au plus ancien : on prend les N derniers
  // messages AVANT le tour courant, puis on remet dans l'ordre chronologique.
  const recentPreviousHistory = (previousHistory ?? []).slice(0, MAX_HISTORY_MESSAGES).reverse();
  // Consignes « vitrine » : ajoutées seulement quand la conversation en parle, et le plafond est relevé d'autant
  // pour qu'elles ne fassent pas tronquer le contexte boutique (qui vient après le prompt).
  const includeVitrine = wantsVitrine([message, ...(previousHistory ?? []).filter((item) => item.role === "user").slice(0, 6).map((item) => String(item.content ?? ""))]);
  const shopifyOnly = Boolean(stores?.length) && (stores ?? []).every((store) => store.platform === "shopify");
  const platformPrompt = shopifyOnly ? VENDEO_SYSTEM_PROMPT.replace(/Chariow/gi, "Shopify") : VENDEO_SYSTEM_PROMPT;
  const systemPrompt = includeVitrine ? `${platformPrompt}\n\n${VITRINE_PROMPT}` : platformPrompt;
  const rawSystemContent = `${systemPrompt}\n\nContexte actuel :\n${safeContext}${documentsContext}`;
  const baseSystemCap = includeVitrine ? MAX_SYSTEM_CONTENT_CHARS + VITRINE_PROMPT.length + 2 : MAX_SYSTEM_CONTENT_CHARS;
  const systemCap = documentAttachments.length ? baseSystemCap + MAX_DOCUMENT_CONTEXT_CHARS : baseSystemCap;
  const boundedSystemContent = rawSystemContent.length > systemCap ? `${rawSystemContent.slice(0, systemCap)}[...system tronqué...]` : rawSystemContent;
  // Les identités et URL produits ne sont jamais tronquées avec les analytics.
  const { data: managedCampaigns, error: managedCampaignError } = await supabase.from("ad_campaigns")
    .select("id,title,product_name,platform,status,external_campaign_id")
    .eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
  const assistantCampaigns: AssistantCampaign[] = managedCampaignError ? [] : (managedCampaigns ?? []);
  const launchFailureContext = launchFailureNote ? `\nMémoire de lancement : ${launchFailureNote}` : "";
  const launchConfirmationInstruction = recapAwaitingApproval
    ? `\n\nUn récapitulatif de campagne vient d'être présenté et attend la réponse de l'utilisateur. Juge le SENS de son dernier message, quelle que soit la formulation, la langue ou les fautes. S'il approuve le récapitulatif (même par une phrase libre comme « fait le lancement »), n'écris aucune phrase libre : réponds uniquement avec [[LANCE_CAMPAGNE]] suivi immédiatement du JSON complet prévu par le schéma de lancement, si l'historique contient toutes les données requises et cohérentes (5 centres d'intérêt au maximum). S'il modifie un paramètre, résume à nouveau la configuration complète et redemande sa validation sans émettre de marqueur. S'il pose une question ou exprime un doute, réponds-y sans émettre de marqueur. Si une donnée requise manque ou est ambiguë, pose une courte question de précision sans marqueur. En cas de doute réel sur l'approbation, demande une courte confirmation. N'affirme jamais qu'une fenêtre ou une carte est prête ou ouverte.`
    : "";
  const connectionContext = (storeConnections ?? []).map((store) => `${store.store_name} (${store.platform}) : ${store.is_active ? store.connection_status ?? "pending" : "inactive"}`).join("; ");
  const unavailableStoreContext = connectionContext
    ? `\nÉtat des connexions boutique (source de vérité, y compris boutiques inactives) : ${connectionContext}. Si l'utilisateur demande une campagne pour une boutique qui n'est pas active et connectée, ou dont l'accès a expiré/été révoqué/a échoué, dis-le explicitement avant de poursuivre et invite-le à la reconnecter depuis Mes boutiques. Ne prétends pas pouvoir lancer pour elle.`
    : "\nAucune boutique enregistrée. Si l'utilisateur veut lancer une campagne liée à une boutique, explique qu'il doit d'abord connecter une boutique dans Mes boutiques.";
  const systemContent = `${boundedSystemContent}${unavailableStoreContext}${campaignCatalogContext}${campaignManagementContext(assistantCampaigns)}${launchFailureContext}${launchConfirmationInstruction}`;

  // L'historique de la conversation en cours est toujours transmis : c'est la mémoire
  // du tunnel de création de campagne. On ne le supprime plus jamais pour économiser
  // de la place ; seul le contexte analytique (ci-dessus) est raccourci si besoin.
  const safeHistory = recentPreviousHistory.map((item) => {
    const raw = typeof item.content === "string" ? item.content : "";
    const content = raw.length > MAX_MESSAGE_CHARS ? `${raw.slice(0, MAX_MESSAGE_CHARS)}[...troné...]` : raw;
    return { role: item.role as "user" | "assistant", content };
  });

  // Le tour courant est toujours ajouté explicitement en dernier, avec le rôle "user" —
  // ça garantit que la conversation envoyée aux modèles ne se termine jamais par un tour
  // assistant, quel que soit le contenu de l'historique. Les pièces jointes image/vidéo
  // sont rattachées ici (attachments), en plus d'une courte note textuelle de secours au
  // cas où le modèle utilisé ne supporte pas la vision ; les documents sont signalés par
  // leur nom, leur contenu étant déjà dans le contexte système ci-dessus.
  const mediaAttachments = attachments.filter((a) => a.type === "image" || a.type === "video");
  const attachmentNote = mediaAttachments.length
    ? `\n\n(Pièce(s) jointe(s) envoyée(s) par l'utilisateur : ${mediaAttachments.map((a) => (a.type === "video" ? "vidéo" : "image")).join(", ")})`
    : "";
  const documentNote = currentDocumentAttachments.length
    ? `\n\n(Document(s) joint(s) par l'utilisateur : ${currentDocumentAttachments.map((d) => d.name ?? "document").join(", ")} — contenu fourni dans le contexte ci-dessus)`
    : "";
  const currentTurnContent = `${message}${attachmentNote}${documentNote}`;
  const currentTurn = {
    role: "user" as const,
    content: currentTurnContent.length > MAX_MESSAGE_CHARS ? `${currentTurnContent.slice(0, MAX_MESSAGE_CHARS)}[...troné...]` : currentTurnContent,
    attachments: attachments.length ? attachments : undefined,
  };

  try {
    answer = await askOpenRouter(
      [{ role: "system", content: systemContent }, ...safeHistory, currentTurn],
      { timeoutMs: 60000, overloadRetries: 2 }
    );
  } catch (openRouterError) {
    console.error("OpenRouter chat error", openRouterError instanceof OpenRouterApiError ? { status: openRouterError.status } : openRouterError instanceof Error ? openRouterError.name : "unknown");
    if (openRouterError instanceof OpenRouterApiError && openRouterError.status === 503) {
      return NextResponse.json({
        error: body?.locale === "en"
          ? "OpenRouter is experiencing high demand despite automatic retries. Please try again in a few moments."
          : "OpenRouter est saturé malgré les réessais automatiques. Réessaie dans quelques instants.",
        code: "AI_OVERLOADED",
        conversationId,
        conversationTitle,
      }, { status: 503, headers: { "Retry-After": "15" } });
    }
    if (openRouterError instanceof OpenRouterApiError && openRouterError.status === 429) {
      const retryAfter = openRouterError.retryAfter && /^\d+$/.test(openRouterError.retryAfter) ? openRouterError.retryAfter : "30";
      return NextResponse.json({
        error: body?.locale === "en"
          ? "The AI models are temporarily rate limited. Please try again in a few moments."
          : "Les modèles IA sont temporairement limités. Réessaie dans quelques instants.",
        code: "AI_RATE_LIMITED",
        conversationId,
        conversationTitle,
      }, { status: 503, headers: { "Retry-After": retryAfter } });
    }
    return NextResponse.json({ error: "Le service IA est temporairement indisponible. Réessaie dans quelques instants." }, { status: 502 });
  }
  answer = cleanAiText(answer, { preserveStrong: true });
  const userProvidedUrls = (previousHistory ?? []).filter((item) => item.role === "user").map((item) => String(item.content ?? "")).concat(message).flatMap((text) => text.match(/https?:\/\/[^\s<>"\]]+/g) ?? []);
  answer = resolveCampaignAnswer(answer, campaignCatalog, { userProvidedUrls, locale: body?.locale, conversationId });
  answer = resolveCampaignActionProposal(answer, assistantCampaigns, body?.locale);
  // [[CREE_VITRINE]] : le serveur valide le JSON, crée la vitrine et remplace la balise par le lien.
  // Images jointes (la plus récente d'abord) : le logo est repris depuis là, jamais depuis une URL donnée par l'IA.
  const vitrineImageUrls = [
    ...attachments.filter((a) => a.type === "image").map((a) => a.url),
    ...(previousHistory ?? []).flatMap((item) => {
      const raw = (item as { attachments?: Array<{ url?: string; type?: string }> }).attachments;
      return Array.isArray(raw) ? raw.filter((a) => a?.type === "image" && typeof a.url === "string").map((a) => a.url as string) : [];
    }),
  ];
  answer = await processVitrineAnswer({
    answer,
    supabase,
    userId: user.id,
    imageUrls: vitrineImageUrls,
    hasPriorAssistantTurn: (previousHistory ?? []).some((item) => item.role === "assistant"),
  });
  // Toute réponse qui contient le tag de lancement est validée côté serveur, quel que soit le
  // message de l'utilisateur : un JSON valide est re-sérialisé proprement, un JSON invalide est
  // remplacé par un message clair (jamais de tag brut enregistré, qui n'ouvrirait aucune pop-up).
  if (answer.includes(LAUNCH_TAG)) {
    const payload = parseLaunchPayload(answer);
    answer = payload ? serializeLaunchPayload(payload) : launchConfirmationFallback(body?.locale === "en" ? "en" : "fr");
  } else if (
    recapAwaitingApproval &&
    /\b(?:carte|fenêtre|pop[- ]?up|card|window)\b[\s\S]{0,80}\b(?:prête|ouverte|ready|open)\b/i.test(answer)
  ) {
    // Sans JSON valide, l'interface n'ouvrira aucune fenêtre : ne laisse pas le modèle prétendre le contraire.
    answer = launchConfirmationFallback(body?.locale === "en" ? "en" : "fr");
  }
  const { data: assistant, error: assistantError } = await supabase.from("messages").insert({ user_id: user.id, store_id: storeId, role: "assistant", content: answer, conversation_id: conversationId }).select("id, role, content, attachments, created_at").single();
  if (assistantError) return NextResponse.json({ error: assistantError.message }, { status: 500 });
  await supabase.from("conversations").update({ updated_at: new Date().toISOString() }).eq("id", conversationId);
  return NextResponse.json({ message: assistant, conversationId, conversationTitle, usage: { free_used: quota.free_messages_used, free_limit: quota.free_messages_limit, used: quota.messages_used_this_month, limit: quota.messages_limit, trial_active: quota.trial_ends_at, status: quota.status, plan: quota.plan } }, { headers: chariowRetryAfter ? { "Retry-After": chariowRetryAfter } : undefined });
}
