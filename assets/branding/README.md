# Branding assets

Ramu's logo is the icon's mark followed by the name in plain type, in whatever font the surface uses. The Ramu name, logo and icon are trademarks; see [trademarks](../../TRADEMARKS.md) before using them in a fork.

`r-shape.svg` supplies the icon's `r`. The generated SVG, PNG, and ICNS assets are checked in; builds do not require a logo generator.

Startup animation lives in `Brand.tsx`, `main.tsx`, and `styles.css`.

macOS 26+ Liquid Glass icon: `Ramu.icon` is the Icon Composer source (flat background plus separate `r` and dot layers; the system adds the glass edge). `Assets.car` is its checked-in compile, rebuilt with `xcrun actool Ramu.icon --compile <dir> --platform macosx --minimum-deployment-target 26.0 --app-icon Ramu --output-partial-info-plist <dir>/p.plist`. `icon.icns` and `icon.png` remain the pre-26 and Linux fallback.
