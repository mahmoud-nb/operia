import type { Lang, Text } from '~/i18n'
import { REPO_URL } from './repo'

// ─────────────────────────────────────────────────────────────────────────────
// OFFRES ET PRIX : le seul endroit à modifier.
// L'accueil, la page des tarifs, le tableau comparatif et la recherche en dépendent.
//
// `buy` : adresse où s'abonner. Tant qu'elle est vide, le site dit que l'offre
// n'est pas encore en vente et propose d'essayer Operia à la place.
// ─────────────────────────────────────────────────────────────────────────────

export const CURRENCY = 'EUR'
/** Les prix sont hors taxes : cette mention accompagne chaque prix affiché. */
export const PERIODS: Record<'month' | 'year', Text> = {
  month: { fr: 'HT par mois', en: 'per\u00a0month, excl.\u00a0VAT' },
  year: { fr: 'HT par an', en: 'per\u00a0year, excl.\u00a0VAT' },
}

/** Texte de la licence : les conditions gratuites y sont fixées, à garder d'accord avec les offres. */
export const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`

export type OfferId = 'community' | 'pro' | 'agency'
export interface Offer { id: OfferId, name: Text, audience: Text, businesses: number, users: number, month: number, year: number, buy: string }

export const OFFERS: Offer[] = [
  {
    id: 'community',
    name: { fr: 'Community', en: 'Community' },
    audience: { fr: 'Vous gérez votre propre activité.', en: 'You run your own business.' },
    businesses: 1, users: 1, month: 0, year: 0, buy: '',
  },
  {
    id: 'pro',
    name: { fr: 'Pro', en: 'Pro' },
    audience: { fr: 'Vous êtes freelance et suivez quelques clients.', en: 'You are a freelancer with a few clients.' },
    businesses: 5, users: 1, month: 16, year: 160, buy: '',
  },
  {
    id: 'agency',
    name: { fr: 'Agence', en: 'Agency' },
    audience: { fr: 'Vous êtes plusieurs à suivre de nombreux clients.', en: 'You are a team with many clients.' },
    businesses: 25, users: 5, month: 69, year: 690, buy: '',
  },
]

/** Ce que chaque offre ajoute à la précédente. */
export const FEATURES: { from: OfferId, text: Text }[] = [
  { from: 'community', text: { fr: 'L’orchestrateur et ses onze agents', en: 'The orchestrator and its eleven agents' } },
  { from: 'community', text: { fr: 'La mémoire de l’entreprise', en: 'The company’s memory' } },
  { from: 'community', text: { fr: 'Votre validation avant chaque action', en: 'Your approval before every action' } },
  { from: 'community', text: { fr: 'La simulation, sans clé API', en: 'Simulation, with no API key' } },
  { from: 'community', text: { fr: 'Tous les modèles d’IA, y compris locaux', en: 'All AI models, including local ones' } },
  { from: 'pro', text: { fr: 'Résultats relevés par vos connecteurs', en: 'Results read by your connectors' } },
  { from: 'pro', text: { fr: 'Un budget d’IA par client', en: 'An AI budget for each client' } },
  { from: 'pro', text: { fr: 'Rapports d’activité en PDF', en: 'Activity reports as PDFs' } },
  { from: 'pro', text: { fr: 'Routines communes à plusieurs clients', en: 'Routines shared across clients' } },
  { from: 'agency', text: { fr: 'Comptes et rôles pour l’équipe', en: 'Accounts and roles for the team' } },
  { from: 'agency', text: { fr: 'Relecture par vos clients, via un lien', en: 'Client review through a link' } },
  { from: 'agency', text: { fr: 'Rapports à la marque de l’agence', en: 'Reports under your agency’s brand' } },
]

const rank = (id: OfferId) => OFFERS.findIndex(o => o.id === id)
export const includes = (offer: OfferId, feature: { from: OfferId }) => rank(offer) >= rank(feature.from)

export const price = (value: number, lang: Lang) => new Intl.NumberFormat(lang === 'fr' ? 'fr-FR' : 'en-GB', { style: 'currency', currency: CURRENCY, minimumFractionDigits: 0 }).format(value)

/** Mois offerts par le paiement annuel, s'ils sont les mêmes pour toutes les offres payantes (sinon 0 : rien n'est affiché). */
export const freeMonths = (() => {
  const all = OFFERS.filter(o => o.month).map(o => 12 - o.year / o.month)
  return all.every(n => n === all[0] && Number.isInteger(n) && n > 0) ? all[0]! : 0
})()

export const businesses = (n: number, lang: Lang) => lang === 'fr' ? `${n} business ${n > 1 ? 'actifs' : 'actif'}` : `${n} active ${n > 1 ? 'businesses' : 'business'}`
export const users = (n: number, lang: Lang) => lang === 'fr' ? `${n} ${n > 1 ? 'utilisateurs' : 'utilisateur'}` : `${n} ${n > 1 ? 'users' : 'user'}`

/** Passages ajoutés à la recherche. */
export const offerPassages = (lang: Lang) => OFFERS.map((o) => {
  const cost = o.month
    ? `${price(o.month, lang)} ${PERIODS.month[lang]} ${lang === 'fr' ? 'ou' : 'or'} ${price(o.year, lang)} ${PERIODS.year[lang]}`
    : lang === 'fr' ? 'Gratuit' : 'Free'
  return { id: o.id, title: `${lang === 'fr' ? 'Offre' : 'Plan'} ${o.name[lang]}`, text: `${cost}. ${businesses(o.businesses, lang)}, ${users(o.users, lang)}. ${FEATURES.filter(f => f.from === o.id).map(f => f.text[lang]).join(', ')}.` }
})
