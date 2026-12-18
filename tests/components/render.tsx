// Render a component inside the language context, as the app does.
import {readFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ReactElement} from 'react';
import {fireEvent, render, screen} from '@testing-library/react';
import {LanguageContext, translations, type Language, type TranslationKey} from '@/i18n';

/**
 * Put the app's stylesheet in the page, so getComputedStyle gives the opacities index.css
 * sets for the diagrams. jsdom cannot load Tailwind's @import, so that is left out.
 */
export function addAppStylesheet(): void {
  // A path, not a URL: jsdom replaces the URL class with its own, which fs does not take.
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../src/index.css'), 'utf8');
  const style = document.createElement('style');
  style.textContent = css.replace(/^@import .*$/m, '');
  document.head.append(style);
}

/** An element's fill opacity and opacity as drawn: its attributes are not counted. */
export const fillOpacity = (element: Element): string => getComputedStyle(element).getPropertyValue('fill-opacity');
export const opacity = (element: Element): string => getComputedStyle(element).getPropertyValue('opacity');

export function renderWithLanguage(ui: ReactElement, lang: Language = 'en') {
  const value = {lang, t: (key: TranslationKey) => translations[lang][key]};
  return render(<LanguageContext.Provider value={value}>{ui}</LanguageContext.Provider>);
}

/** The English text of a translation key, to find elements by their label. */
export const en = (key: TranslationKey): string => translations.en[key];

/** Pick an option in one of the app's dropdowns, as a visitor would: open it, click the option. */
export function chooseOption(dropdown: string | RegExp, option: string | RegExp): void {
  fireEvent.click(screen.getByRole('combobox', {name: dropdown}));
  fireEvent.click(screen.getByRole('option', {name: option}));
}

/** What a dropdown shows as chosen. */
export function dropdownValue(dropdown: string | RegExp): string {
  return screen.getByRole('combobox', {name: dropdown}).textContent;
}
