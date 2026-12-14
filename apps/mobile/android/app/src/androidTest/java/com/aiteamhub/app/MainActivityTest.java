package com.aiteamhub.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;

import android.content.Context;

import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;

import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * On-device smoke test: the shell launches with the right identity and the
 * connect screen (bundled index.html) is present in the APK assets.
 */
@RunWith(AndroidJUnit4.class)
public class MainActivityTest {

    @Test
    public void useAppContext() {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        assertEquals("com.aiteamhub.app", context.getPackageName());
    }

    @Test
    public void bundledConnectScreenExists() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        // cap sync copies webDir (src/) into assets/public/ — index.html must ship.
        String[] publicAssets = context.getAssets().list("public");
        assertNotNull(publicAssets);
        boolean hasIndex = false;
        for (String a : publicAssets) {
            if ("index.html".equals(a)) {
                hasIndex = true;
                break;
            }
        }
        assertTrue("index.html missing from APK assets/public — did cap sync run?", hasIndex);
    }

    private static void assertTrue(String msg, boolean cond) {
        org.junit.Assert.assertTrue(msg, cond);
    }
}
