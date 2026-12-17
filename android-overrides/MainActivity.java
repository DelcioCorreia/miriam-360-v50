package com.miriam360.app;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;

/**
 * Miriam 360 · Android
 * window.MiriamAndroid.print(titulo) / printPortrait(titulo): PDFs A4 com o serviço de impressão.
 * window.MiriamAndroid.shareWhatsApp(base64, ficheiro, titulo): abre o WhatsApp com o PDF anexado
 * para se escolher o contacto (WhatsApp, depois WhatsApp Business, senão a folha de partilha).
 */
public class MainActivity extends BridgeActivity {
    private static final String[] WHATSAPP_PACKAGES = { "com.whatsapp", "com.whatsapp.w4b" };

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

        @JavascriptInterface
        public void shareWhatsApp(final String base64, final String fileName, final String title) {
            runOnUiThread(() -> {
                try {
                    File dir = new File(getCacheDir(), "partilhas");
                    if (!dir.exists() && !dir.mkdirs()) throw new IllegalStateException("cache");
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    String name = (fileName == null || fileName.trim().isEmpty()) ? "Miriam360.pdf" : fileName.replaceAll("[\\\\/:*?\"<>|]", "-");
                    File file = new File(dir, name);
                    try (FileOutputStream out = new FileOutputStream(file)) {
                        out.write(Base64.decode(base64, Base64.DEFAULT));
                    }
                    Uri uri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", file);
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("application/pdf");
                    send.putExtra(Intent.EXTRA_STREAM, uri);
                    if (title != null && !title.trim().isEmpty()) send.putExtra(Intent.EXTRA_TEXT, title.trim());
                    send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    for (String pkg : WHATSAPP_PACKAGES) {
                        try {
                            send.setPackage(pkg);
                            startActivity(send);
                            return;
                        } catch (ActivityNotFoundException ignored) {
                            // Tenta o próximo.
                        }
                    }
                    send.setPackage(null);
                    startActivity(Intent.createChooser(send, "Enviar PDF"));
                } catch (Exception error) {
                    Toast.makeText(MainActivity.this, "Não foi possível partilhar o PDF.", Toast.LENGTH_LONG).show();
                }
            });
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
