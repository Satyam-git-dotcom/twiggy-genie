// Only these browser resources are public. Never serve the project directory.
const assets = Object.fromEntries(
  [
    "kitchen.jpg",
    "food.jpg",
    "chai.jpg",
    "font.css",
    "genie.css",
    "studio.js",
    "studio.css",
    "OFL.txt",
    "Fraunces-OFL.txt",
    "fonts-OFL.txt",
  ].map((file) => [file, "public/" + file]),
);
export default {
  ...assets,
  "gsap.min.js": "node_modules/gsap/dist/gsap.min.js",
  "lottie.min.js": "node_modules/lottie-web/build/player/lottie_light.min.js",
};
