# Design System

Tokens and component classes live in `apps/web/src/index.css`.

## Colour

| Token | Light | Dark | Use |
|---|---|---|---|
| `bg` | `#f7f8fa` | `#0b1318` | page |
| `surface` | `#ffffff` | `#121c23` | cards, bars |
| `surface-2` | `#f1f5f6` | `#19262f` | hover, quiet fills |
| `ink` | `#17212b` | `#e6edf2` | text |
| `muted` | `#5b6b7f` | `#92a4b5` | secondary text |
| `line` | `#e2e8f0` | `#243440` | borders |
| `primary` | `#0f766e` | `#2dd4bf` | actions, current page |
| `success` / `warning` / `danger` | `#047857` `#b45309` `#dc2626` | `#34d399` `#fbbf24` `#f87171` | status only |
| `series-1` / `series-2` | `#0d9488` `#d97706` | same | charts |

Status colours are never used for chart series. A negative balance also shows a minus sign, so meaning does not depend on colour.

## Type

Inter for Latin, Hind Siliguri for Bangla. Body 14 px (15 px in Bangla). Amounts and counts use tabular figures (`.num`, `.table .r`).

## Components

Classes: `card`, `btn` (`btn-primary`, `btn-danger`, `btn-sm`), `input`, `label`, `table`.
React (`components/ui.tsx`): `Page`, `Card`, `Stat`, `StatGrid`, `Money`, `Badge`, `Dialog`, `FormDialog`.

## Layout

- Desktop: sidebar and top bar (mess, month, language, theme, notifications).
- Narrow screens: bottom bar (Dashboard, Meals, Bazar, Members, More) and a drawer. Meals switch to a one-day view with large buttons. Wide tables scroll inside their card.

## Motion and access

A short fade-in on page change, disabled by `prefers-reduced-motion`. Visible focus outlines. Dialogs use the native `<dialog>` element.

## Language

`lib/i18n.ts` maps English text to Bangla; a missing entry shows the English text.
