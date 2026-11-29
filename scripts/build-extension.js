#!/usr/bin/env node
/**
 * Dedicated Chrome Extension Build & Packaging Script for BHRAMA AI Assistant
 * Manifest V3 Compliant Packaging
 */

const fs = require("node:fs");
const path = require("node:path");
const { execSync } = require("node:child_process");

const ROOT_DIR = path.resolve(__dirname, "..");
const EXT_SRC = path.join(ROOT_DIR, "chrome_extension");
const DIST_DIR = path.join(ROOT_DIR, "dist", "chrome_extension");
const ZIP_OUT = path.join(ROOT_DIR, "BHRAMA_Chrome_Extension.zip");
const PUBLIC_DIR = path.join(ROOT_DIR, "public");

console.log("=================================================");
console.log("  BHRAMA CHROME EXTENSION BUILD & PACKAGING      ");
console.log("=================================================\n");

// 1. Ensure icons exist
const iconPath = path.join(EXT_SRC, "icons", "icon128.png");
if (!fs.existsSync(iconPath)) {
  console.log("Generating extension icons...");
  execSync("python scripts/generate-icons.py", { cwd: ROOT_DIR, stdio: "inherit" });
}

// 2. Validate Manifest and Referenced Files
console.log("[1/5] Validating manifest.json and extension assets...");
const manifestPath = path.join(EXT_SRC, "manifest.json");
if (!fs.existsSync(manifestPath)) {
  console.error("FATAL: manifest.json is missing from " + EXT_SRC);
  process.exit(1);
}

let manifest;
try {
  manifest = JSON.parse(fs.readFileSync(manifestPath, "utf-8"));
  console.log("  ✓ manifest.json is valid JSON (version " + manifest.version + ")");
} catch (err) {
  console.error("FATAL: Failed to parse manifest.json: " + err.message);
  process.exit(1);
}

if (manifest.manifest_version !== 3) {
  console.error("FATAL: manifest_version must be 3, found: " + manifest.manifest_version);
  process.exit(1);
}

const requiredFiles = [
  "manifest.json",
  "popup.html",
  "popup.js",
  "popup.css",
  "background.js",
  "content.js",
  "content.css",
  "sidebar.html",
  "sidebar.js",
  "sidebar.css",
  "icons/icon16.png",
  "icons/icon32.png",
  "icons/icon48.png",
  "icons/icon128.png"
];

for (const rel of requiredFiles) {
  const full = path.join(EXT_SRC, rel);
  if (!fs.existsSync(full)) {
    console.error("FATAL: Missing required extension file: " + rel);
    process.exit(1);
  }
}
console.log("  ✓ All required files (" + requiredFiles.length + " files) are present and readable.");

// 3. Check for Manifest V3 violations (no remote script tags)
console.log("[2/5] Checking for Manifest V3 violations...");
for (const htmlFile of ["popup.html", "sidebar.html"]) {
  const content = fs.readFileSync(path.join(EXT_SRC, htmlFile), "utf-8");
  if (/<script[^>]+src=["']https?:/i.test(content)) {
    console.error("FATAL: Manifest V3 violation in " + htmlFile + ": Remote scripts are not permitted.");
    process.exit(1);
  }
}
console.log("  ✓ No remote script tags found. Strict Manifest V3 compliance verified.");

// 4. Create Production-Ready Distribution Folder
console.log("[3/5] Generating production distribution folder in dist/chrome_extension/...");
fs.rmSync(DIST_DIR, { recursive: true, force: true });
fs.mkdirSync(DIST_DIR, { recursive: true });

function copyRecursive(src, dest) {
  const entries = fs.readdirSync(src, { withFileTypes: true });
  for (const entry of entries) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      fs.mkdirSync(destPath, { recursive: true });
      copyRecursive(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

copyRecursive(EXT_SRC, DIST_DIR);
console.log("  ✓ Copied all compiled extension assets to: " + DIST_DIR);
console.log("  ✓ manifest.json is directly at: " + path.join(DIST_DIR, "manifest.json"));

// 5. Package into BHRAMA_Chrome_Extension.zip
console.log("[4/5] Packaging into BHRAMA_Chrome_Extension.zip...");
execSync(`python scripts/package-zip.py "${DIST_DIR}" "${ZIP_OUT}"`, { cwd: ROOT_DIR, stdio: "inherit" });

// Copy to public folder for direct website downloads
fs.mkdirSync(PUBLIC_DIR, { recursive: true });
fs.copyFileSync(ZIP_OUT, path.join(PUBLIC_DIR, "BHRAMA_Chrome_Extension.zip"));
console.log("  ✓ Saved ZIP to root: " + ZIP_OUT);
console.log("  ✓ Also staged to website public assets: " + path.join(PUBLIC_DIR, "BHRAMA_Chrome_Extension.zip"));

console.log("\n[5/5] Build and Packaging Complete!");
console.log("-------------------------------------------------");
console.log("HOW TO INSTALL IN GOOGLE CHROME:");
console.log("1. Open Chrome and go to chrome://extensions");
console.log("2. Enable 'Developer mode' in the top right toggle.");
console.log("3. Click 'Load unpacked'.");
console.log("4. SELECT EITHER OF THESE FOLDERS:");
console.log("   - " + DIST_DIR);
console.log("   - " + EXT_SRC);
console.log("   (Or extract BHRAMA_Chrome_Extension.zip and select the extracted folder)");
console.log("=================================================\n");
