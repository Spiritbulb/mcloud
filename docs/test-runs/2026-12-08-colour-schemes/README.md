# Colour schemes: before and after

Manual check for `docs/superpowers/plans/2026-12-08-storefront-colour-schemes.md`. The goal is that existing stores
look "close enough" after the switch: text, buttons, accents and main backgrounds unchanged; tinted blends may shift.

Shots: `before/` (staging at 9b91497, light browser colour scheme) and `after/` (the branch). Per store: `home`
(1280×900, full page), `home-m` (390×844), `login`, and `product` when the home page links to one.

| Store | Layout | Colour mode | Why it is in the sample |
|---|---|---|---|
| munch-hub | unset | unset | custom primary, most products |
| spiritb (Weird Candy) | studio | dark | forced dark |
| venceapparel | studio | dark | forced dark |
| yours-truly | classic-2 | auto | custom colours |
| locd26 | classic-2 | light | custom background |
| reeeaach | classic | unset | default colours |
| southernbypass-4440 | portfolio (unknown, falls back) | unset | unknown layout id |
| margical-brands | unset | unset | no saved colours at all |

No active store uses the soft layout, so soft has no before and after pair.

## Results

Compared side by side on the home, mobile home, login and product shots (2026-12-08, local dev).

| Store | Result |
|---|---|
| munch-hub | Same. Orange hero band, orange monogram logo and orange buttons unchanged. |
| spiritb (Weird Candy) | Fixed, as intended. Before: near-white headline on a white hero (unreadable) and no logo in the dark header. After: dark headline and button on the same white band, logo shown, header, sections and footer dark. |
| venceapparel | Fixed, same as Weird Candy: the hero headline reads and the header shows the logo. |
| yours-truly | Same. Photo hero, frosted card and teal buttons unchanged. (Product shot in `after/` only: the before run found no product link on its home.) |
| locd26 | Same colours. The hero card shows in the after shot only because the before shot caught its fade-in at the start. |
| reeeaach | Same. Dark hero band with the white card, as before. |
| southernbypass-4440 | Same. |
| margical-brands | Same. |

Login pages now wear the store's colours. On the forced-dark stores the login page is dark too, where before it was a
white page under a dark header. That change is intended: account pages were not theme aware.

Small shifts, accepted as "close enough": none visible at this size. Tinted surfaces (muted panels, borders) are now
mixed from each scheme's own colours, so they can differ slightly on close inspection.
