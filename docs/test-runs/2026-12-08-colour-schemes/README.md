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

(filled in after the change)
