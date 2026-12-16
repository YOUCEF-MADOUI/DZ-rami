package dz.rami.app;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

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
        keepClearOfSystemBars();
    }

    /**
     * 1.8.3 : depuis Android 15 la page s'étend sous la barre d'état, la barre de
     * navigation et le clavier, et certaines WebView n'annoncent pas ces marges au
     * CSS (la flèche de la messagerie était cachée). On réserve la place ici, pour
     * tous les écrans ; la page ne reçoit alors plus de marges (pas de double).
     */
    private void keepClearOfSystemBars() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return;
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#0F172A"));
        View webView = getBridge().getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars()
                | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            ViewGroup.MarginLayoutParams margins = (ViewGroup.MarginLayoutParams) view.getLayoutParams();
            margins.setMargins(insets.left, insets.top, insets.right, insets.bottom);
            view.setLayoutParams(margins);
            return WindowInsetsCompat.CONSUMED;
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
