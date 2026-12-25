// Every JSON file in /lang is a language. To add one, copy en.json and translate it.
import { readFileSync, readdirSync } from 'node:fs';

const dir = new URL('../lang/', import.meta.url);
export const languages = Object.fromEntries(readdirSync(dir).filter((f) => f.endsWith('.json'))
  .map((f) => [f.slice(0, -5), JSON.parse(readFileSync(new URL(f, dir), 'utf8'))]));
const fallback = languages[process.env.FLIPPDF_LANG] ? process.env.FLIPPDF_LANG : 'en';
const known = (l) => (l && Object.hasOwn(languages, l) ? l : null);

// Order: ?lang= in the address, saved choice, browser languages, server default
export function pickLanguage(req, query) {
  const cookie = /(?:^|;\s*)flip_lang=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
  const accepted = (req.headers['accept-language'] || '').split(',')
    .map((p) => p.split(';')[0].trim().slice(0, 2).toLowerCase()).find(known);
  return known(query?.get('lang')) || known(cookie) || accepted || fallback;
}

export function translate(lang, key, params = {}) {
  const words = languages[lang];
  const plural = 'n' in params && `${key}_${new Intl.PluralRules(lang).select(params.n)}`;
  const text = words[plural] ?? words[key] ?? languages.en[plural] ?? languages.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, p) => (typeof params[p] === 'number' ? params[p].toLocaleString(lang) : params[p] ?? ''));
}
