# Image credits

## Restaurant cover photos (`public/food/restaurants/`)

There are **120 unique cover photos**, one per restaurant in the supplied dataset.

- Each restaurant is mapped to a file by cuisine and by its position in the
  sorted restaurant list of that cuisine (`R001`…`R120`). No two restaurants
  share the same cover file.
- **`<cuisine>-01.jpg`** is the original category photograph for that cuisine
  (the Pexels images listed below), centre-cropped to 640×360.
- **`<cuisine>-02.jpg` and later** are tiles cut from AI-generated food photo
  grids. Each grid was generated for this project (6 different dishes per
  grid, 3 columns × 2 rows), then cropped to 16:9 and saved as 400×225 JPEG.
  These tiles cover South Indian, Indo-Chinese, biryani, street food, healthy,
  dessert, North Indian and seafood dishes.
- These images are illustrative. They do not claim to show the exact dish from
  the dataset.
- The files are served at `/food/restaurants/…` by the Node server (from
  `dist/food/restaurants/`) and by Vite in development (`public/`). If an image
  is missing, the card falls back to the cuisine category photo.

## Category and dish photos (`src/assets/food/`)

Pexels food photography, bundled into the single-file web app and used for
dish cards, cart hero art and category fallbacks:

- Pure Punjabi (Pexels)
- Jack Baghel (Pexels)
- Alberta Studios / Harish .P (Pexels)
- Nano Erdozain (Pexels)
- Swapnali Khaire (Pexels)
- Novkov Visuals (Pexels)
- Dino Uniyal (Pexels)
- Ganshyam Ramchandanni (Pexels)
- Aditya Mara (Pexels)
- Chait Goli (Pexels)

## Fonts and icons

- Fraunces and DM Sans (Fontsource, SIL OFL)
- Lucide icons (ISC)
