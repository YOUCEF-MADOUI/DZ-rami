package dz.rami.app;

import android.os.Bundle;
import android.view.WindowManager;

import com.getcapacitor.BridgeActivity;

/**
 * Coquille native minimale : Capacitor charge l'export web (out/) dans sa WebView.
 *
 * Ajouts : l'écran reste allumé pendant une partie (une manche peut durer
 * plusieurs minutes sans interaction tactile sur le téléphone), et le module
 * ApkUpdater de la mise à jour obligatoire (1.3.0).
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Local plugins must be registered before the bridge starts.
        registerPlugin(ApkUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }
}
