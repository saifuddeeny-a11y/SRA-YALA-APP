package th.sra.savings;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** เปิดแอป SRA Savings (https://sra-savings.vercel.app/app/) แบบเต็มจอ — แก้เว็บแล้วแอปได้เวอร์ชันล่าสุดเอง */
public class MainActivity extends Activity {
  private static final String HOST = "sra-savings.vercel.app";
  private static final String START = "https://" + HOST + "/app/?source=apk";
  private static final int PICK_FILE = 1;
  private WebView web;
  private View offline;
  private boolean failed;
  private ValueCallback<Uri[]> fileCallback;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    FrameLayout root = new FrameLayout(this);
    web = new WebView(this);
    web.setBackgroundColor(Color.TRANSPARENT);
    root.addView(web, new FrameLayout.LayoutParams(-1, -1));
    offline = offlineView();
    offline.setVisibility(View.GONE);
    root.addView(offline, new FrameLayout.LayoutParams(-1, -1));
    setContentView(root);

    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setTextZoom(100);

    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
        Uri u = Uri.parse(url);
        // หน้าในระบบเปิดในแอป ลิงก์อื่นและเบอร์โทรส่งให้แอปของเครื่อง
        if ("https".equals(u.getScheme()) && HOST.equals(u.getHost())) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (ActivityNotFoundException e) { /* ไม่มีแอปรองรับ */ }
        return true;
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
        if (r.isForMainFrame()) { failed = true; web.setVisibility(View.INVISIBLE); offline.setVisibility(View.VISIBLE); }
      }
      @Override public void onPageFinished(WebView v, String url) {
        if (!failed) { offline.setVisibility(View.GONE); web.setVisibility(View.VISIBLE); }
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;
        try { startActivityForResult(p.createIntent(), PICK_FILE); } catch (ActivityNotFoundException e) { fileCallback = null; return false; }
        return true;
      }
    });
    if (state == null || web.restoreState(state) == null) web.loadUrl(START);
  }

  private View offlineView() {
    float d = getResources().getDisplayMetrics().density;
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER);
    box.setBackgroundColor(Color.parseColor("#0a3f33"));
    int pad = (int) (28 * d);
    box.setPadding(pad, pad, pad, pad);
    TextView t = new TextView(this);
    t.setText(R.string.offline_title); t.setTextColor(Color.WHITE); t.setTextSize(22); t.setGravity(Gravity.CENTER);
    TextView m = new TextView(this);
    m.setText(R.string.offline_text); m.setTextColor(Color.parseColor("#dcebe4")); m.setTextSize(17); m.setGravity(Gravity.CENTER);
    m.setPadding(0, (int) (8 * d), 0, (int) (20 * d));
    Button b = new Button(this);
    b.setText(R.string.retry); b.setTextSize(17);
    b.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { failed = false; String u = web.getUrl(); if (u == null || !u.startsWith("https://" + HOST)) web.loadUrl(START); else web.reload(); } });
    box.addView(t); box.addView(m);
    box.addView(b, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
    return box;
  }

  @Override protected void onActivityResult(int code, int result, Intent data) {
    if (code != PICK_FILE || fileCallback == null) return;
    fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
    fileCallback = null;
  }
  @Override public void onBackPressed() { if (web.canGoBack()) web.goBack(); else super.onBackPressed(); }
  @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
  @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }
}
