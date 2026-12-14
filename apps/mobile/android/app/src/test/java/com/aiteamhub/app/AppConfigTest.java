package com.aiteamhub.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.junit.Test;

/**
 * Guards the app identity + security-relevant manifest flags.
 * The APK must stay a thin shell around the shared backend: same appId,
 * cleartext allowed for self-hosted LAN hubs, internet permission present.
 */
public class AppConfigTest {

    private static String readManifest() throws Exception {
        Path manifest = Paths.get("src/main/AndroidManifest.xml");
        if (!Files.exists(manifest)) {
            // Gradle runs unit tests with cwd = module dir; fall back to repo layout.
            manifest = Paths.get("app/src/main/AndroidManifest.xml");
        }
        return new String(Files.readAllBytes(manifest), java.nio.charset.StandardCharsets.UTF_8);
    }

    @Test
    public void applicationIdIsStable() {
        // Must never change without a deliberate migration — installed users
        // would otherwise lose the app update path.
        assertEquals("com.aiteamhub.app", BuildConfig.APPLICATION_ID);
    }

    @Test
    public void manifestRequestsInternet() throws Exception {
        assertTrue(readManifest().contains("android.permission.INTERNET"));
    }

    @Test
    public void manifestAllowsCleartextForSelfHostedHubs() throws Exception {
        // Self-hosted hubs commonly run plain http inside a LAN.
        assertTrue(readManifest().contains("android:usesCleartextTraffic=\"true\""));
    }

    @Test
    public void manifestExportsLauncherActivity() throws Exception {
        String manifest = readManifest();
        assertTrue(manifest.contains("android.intent.action.MAIN"));
        assertTrue(manifest.contains("android.intent.category.LAUNCHER"));
    }

    @Test
    public void manifestDoesNotDisableBackupSecurityFlagsUnexpectedly() throws Exception {
        // allowBackup is true (default) — fine for a control console, but the
        // flag must be explicitly present so reviewers can see the choice.
        assertTrue(readManifest().contains("android:allowBackup="));
    }

    @Test
    public void capacitorConfigUsesExpectedAppId() throws Exception {
        Path cfg = Paths.get("../capacitor.config.json");
        if (!Files.exists(cfg)) cfg = Paths.get("capacitor.config.json");
        if (!Files.exists(cfg)) return; // config consumed at sync time only
        String json = new String(Files.readAllBytes(cfg), java.nio.charset.StandardCharsets.UTF_8);
        Matcher m = Pattern.compile("\"appId\"\\s*:\\s*\"([^\"]+)\"").matcher(json);
        assertTrue("capacitor.config.json must declare appId", m.find());
        assertEquals("com.aiteamhub.app", m.group(1));
    }
}
