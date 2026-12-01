import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { access, chmod, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const androidDir = path.join(appRoot, "android");
const signingDir = path.join(androidDir, ".signing");
const keystorePath = path.join(signingDir, "release.keystore");
const propsPath = path.join(signingDir, "release.properties");

function run(command, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd, stdio: "inherit", shell: false });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with ${code ?? 1}`));
    });
  });
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function ensureReleaseKeystore() {
  if (process.env.NUTRI_RELEASE_STORE_FILE) return;
  if (await exists(keystorePath)) return;
  await mkdir(signingDir, { recursive: true });
  const password = randomBytes(24).toString("base64url");
  await run(
    "keytool",
    [
      "-genkeypair",
      "-keystore",
      keystorePath,
      "-storetype",
      "PKCS12",
      "-alias",
      "nutrivibe",
      "-keyalg",
      "RSA",
      "-keysize",
      "2048",
      "-validity",
      "10000",
      "-storepass",
      password,
      "-keypass",
      password,
      "-dname",
      "CN=NutriVibe AI Test, OU=Test, O=NutriVibe, C=KR",
    ],
    androidDir
  );
  await writeFile(
    propsPath,
    ["storePassword=" + password, "keyAlias=nutrivibe", "keyPassword=" + password, ""].join("\n"),
    { mode: 0o600 }
  );
  await chmod(keystorePath, 0o600);
  await chmod(propsPath, 0o600);
}

async function writeSdkLocation() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) return;
  const escaped = sdk.replace(/\\/g, "\\\\");
  await writeFile(path.join(androidDir, "local.properties"), `sdk.dir=${escaped}\n`);
}

async function main() {
  const variant = process.argv[2] === "release" ? "release" : "debug";
  if (!(await exists(path.join(androidDir, "gradlew")))) {
    throw new Error("android/gradlew is missing. Run npx cap add android from app/ first.");
  }
  if (!(await exists(path.join(androidDir, "capacitor-cordova-android-plugins")))) {
    throw new Error("Native plugins are not synced. Run npm run cap:sync from app/ first.");
  }
  await writeSdkLocation();
  if (variant === "release") await ensureReleaseKeystore();
  const gradle = process.platform === "win32" ? "gradlew.bat" : "./gradlew";
  const task = variant === "release" ? "assembleRelease" : "assembleDebug";
  await run(gradle, [task, "--no-daemon", "--max-workers=2"], androidDir);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
