// Only these browser resources are public. Never serve the project directory.
const assets = Object.fromEntries(
  [
    "food.jpg",
    "chai.jpg",
    "font.css",
    "genie.css",
    "studio.js",
    "studio.css",
    "OFL.txt",
    "fonts-OFL.txt",
  ].map((file) => [file, "public/" + file]),
);
export default {
  ...assets,
  "gsap.min.js": "node_modules/gsap/dist/gsap.min.js",
};
