package com.miriam360.app;

import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import com.getcapacitor.BridgeActivity;

/**
 * Miriam 360 · Android
 * Expõe window.MiriamAndroid.print(titulo) para gerar PDFs A4 horizontais com o
 * serviço de impressão do Android ("Guardar como PDF" ou impressora).
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge().getWebView();
        webView.addJavascriptInterface(new PrintBridge(), "MiriamAndroid");
    }

    private final class PrintBridge {
        @JavascriptInterface
        public void print(final String title) {
            printWith(title, PrintAttributes.MediaSize.ISO_A4.asLandscape());
        }

        // Folhas de vencimento: A4 vertical.
        @JavascriptInterface
        public void printPortrait(final String title) {
            printWith(title, PrintAttributes.MediaSize.ISO_A4.asPortrait());
        }

        private void printWith(final String title, final PrintAttributes.MediaSize size) {
            runOnUiThread(() -> {
                WebView webView = getBridge().getWebView();
                PrintManager manager = (PrintManager) getSystemService(PRINT_SERVICE);
                if (manager == null) return;
                String name = (title == null || title.trim().isEmpty()) ? "Miriam 360" : title.trim();
                PrintAttributes attributes = new PrintAttributes.Builder()
                        .setMediaSize(size)
                        .build();
                manager.print(name, webView.createPrintDocumentAdapter(name), attributes);
            });
        }
    }
}
