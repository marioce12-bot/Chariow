import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { askText } from "@/lib/ai/text";
import { detectTextLanguage } from "@/lib/ai/language";
import { htmlToAdText } from "@/lib/ad-campaigns/ad-text";

function cleanAnswer(value: string) {
  return value
    .replace(/^```(?:text|markdown)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(/^\s*["']|["']\s*$/g, "")
    .trim()
    .slice(0, 800);
}

export async function POST(request: Request) {
  const { user, response } = await requireUser();
  if (!user) return response;

  const body = await request.json().catch(() => ({}));
  const productName = typeof body?.productName === "string" ? body.productName.trim().slice(0, 180) : "";
  // La description arrive souvent en HTML : on la nettoie avant de la limiter, sinon les balises mangent la place du vrai texte.
  const productDescription = typeof body?.productDescription === "string" ? htmlToAdText(body.productDescription).slice(0, 4000) : "";
  const price = typeof body?.price === "string" || typeof body?.price === "number" ? String(body.price) : "";
  const currency = typeof body?.currency === "string" ? body.currency.trim().slice(0, 12) : "";
  const platform = typeof body?.platform === "string" ? body.platform : "Meta";
  const objective = typeof body?.objective === "string" ? body.objective : "sales";
  const locale = body?.locale === "en" ? "en" : "fr";

  if (!productName) return NextResponse.json({ error: "Sélectionne d'abord un produit." }, { status: 400 });

  const interfaceLanguage = locale === "en" ? "English" : "français";
  // La pub doit être dans la langue du produit, pas dans celle de l'interface : un produit en anglais donne une pub en anglais.
  const productLanguage = detectTextLanguage(`${productName}. ${productDescription}`);
  const languageRule = productLanguage
    ? `Écris en ${productLanguage === "en" ? "English" : "français"}, la langue du produit. Ne traduis rien.`
    : `Écris dans la même langue que le nom et la description du produit, sans jamais les traduire. Si cette langue n'est pas claire, écris en ${interfaceLanguage}.`;
  const prompt = `Tu es un copywriter publicitaire expert en acquisition pour les créateurs de produits digitaux.
Génère uniquement le texte final d'une publicité, sans titre, sans guillemets, sans commentaire et sans markdown.
${languageRule} Le texte doit être court et naturel (maximum 500 caractères) et respecter cette structure :
1. Une première phrase très accrocheuse (hook) qui arrête le défilement, avec une promesse concrète ou une question forte.
2. Deux ou trois bénéfices orientés résultat, sans inventer de caractéristiques non fournies.
3. Une phrase finale avec un appel à l'action clair.
N'utilise pas de hashtags, de fausses garanties, de chiffres inventés ni de promesses irréalistes.
Plateforme : ${platform}. Objectif : ${objective}.
Produit : ${productName}.
${productDescription ? `Description connue : ${productDescription}.` : "Aucune description détaillée n'est disponible : reste général et ne fabrique pas de détails."}
${price ? `Prix : ${price}${currency ? ` ${currency}` : ""}.` : "Le prix n'est pas fourni : ne l'invente pas."}`;

  try {
    const answer = await askText([{ role: "user", content: prompt }]);
    const text = cleanAnswer(answer);
    if (!text) throw new Error("Réponse IA vide");
    return NextResponse.json({ text });
  } catch (error) {
    console.error("ad copy generation error", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Impossible de générer le texte pour le moment. Réessaie dans quelques instants." }, { status: 502 });
  }
}
