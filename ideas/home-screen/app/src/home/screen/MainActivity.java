package home.screen;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.hardware.ConsumerIrManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.speech.tts.TextToSpeech;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * The phone's only app: the home screen, full screen and always on. Everything you see comes from the home's own
 * server on this phone, so this app never needs updating when the home screen changes.
 */
public class MainActivity extends Activity {
    static final String SERVER = "http://localhost:8123";
    static final String START = SERVER + "/local/home-screen/index.html";
    private static final int MIC = 1, TERMUX = 2;
    private static final long TRY_AGAIN = 4000, WAKE_AGAIN = 180000;

    private final Handler main = new Handler(Looper.getMainLooper());
    private WebView web;
    private Button back;
    private View waiting;
    private boolean failed, loaded;
    private long woken;
    private SpeechRecognizer ears;
    private TextToSpeech voice;
    private boolean voiceReady;
    private String[] afterMic;
    private String[] toSay;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams p = getWindow().getAttributes();
            p.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(p);
        }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        FrameLayout all = new FrameLayout(this);
        all.setBackgroundColor(Color.BLACK);
        web = new WebView(this);
        prepare(web);
        all.addView(web);
        waiting = new Waiting(this);
        all.addView(waiting);
        // Home Assistant's own pages open here too, and this leads back.
        back = new Button(this);
        back.setText("Back to the home screen");
        back.setAllCaps(false);
        back.setVisibility(View.GONE);
        back.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                web.loadUrl(START);
            }
        });
        all.addView(back, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL));
        setContentView(all);
        fill();
        voice = new TextToSpeech(this, new TextToSpeech.OnInitListener() {
            @Override
            public void onInit(int status) {
                voiceReady = status == TextToSpeech.SUCCESS;
                if (voiceReady && toSay != null) speak(toSay[0], toSay[1]);
                toSay = null;
            }
        });
        wakeServer();
        load();
    }

    private void prepare(WebView w) {
        w.setBackgroundColor(Color.BLACK);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setHapticFeedbackEnabled(false);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        w.addJavascriptInterface(new Shell(), "HomeShell");
        w.setWebViewClient(new Pages());
        w.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                boolean ours = isHome(request.getOrigin()) && has(Manifest.permission.RECORD_AUDIO);
                for (String r : request.getResources()) ours &= PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r);
                if (ours) request.grant(request.getResources());
                else request.deny();
            }
        });
    }

    /** Only this phone's own server is shown in here. */
    static boolean isHome(Uri u) {
        return u != null && "http".equals(u.getScheme()) && "localhost".equals(u.getHost()) && u.getPort() == 8123;
    }

    private class Pages extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (isHome(request.getUrl())) return false;
            if (request.isForMainFrame() && "https".equals(request.getUrl().getScheme())) open(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) notYet();
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 400 && isScreen(request.getUrl())) notYet();
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            if (failed) return;
            loaded = true;
            waiting.setVisibility(View.GONE);
            back.setVisibility(isScreen(Uri.parse(url)) || url.contains("/auth/") ? View.GONE : View.VISIBLE);
        }

        /** An old phone can run out of memory. Start the page afresh instead of leaving a black screen. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            recreate();
            return true;
        }
    }

    private static boolean isScreen(Uri u) {
        return isHome(u) && u.getPath() != null && u.getPath().startsWith("/local/home-screen/");
    }

    private final Runnable again = new Runnable() {
        @Override
        public void run() {
            load();
        }
    };

    private void load() {
        failed = false;
        web.loadUrl(START);
    }

    /** The server isn't up: say so, wake it, and keep trying. */
    private void notYet() {
        failed = true;
        waiting.setVisibility(View.VISIBLE);
        if (System.currentTimeMillis() - woken > WAKE_AGAIN) wakeServer();
        main.removeCallbacks(again);
        main.postDelayed(again, TRY_AGAIN);
    }

    /** Start the home's server in Termux. When it's already running, this does nothing. */
    private void wakeServer() {
        woken = System.currentTimeMillis();
        try {
            getPackageManager().getPackageInfo("com.termux", 0);
        } catch (PackageManager.NameNotFoundException e) {
            return;
        }
        if (!has("com.termux.permission.RUN_COMMAND")) {
            requestPermissions(new String[] {"com.termux.permission.RUN_COMMAND"}, TERMUX);
            return;
        }
        Intent i = new Intent("com.termux.RUN_COMMAND").setClassName("com.termux", "com.termux.app.RunCommandService")
            .putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/home")
            .putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[] {"start"})
            .putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
        try {
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i);
            else startService(i);
        } catch (RuntimeException e) {
            // Termux isn't ready. Opening it once starts the server too.
        }
    }

    private boolean has(String permission) {
        return checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        boolean yes = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (code == TERMUX && yes) wakeServer();
        if (code == MIC && afterMic != null) {
            if (yes) listen(afterMic[0]);
            else heard("error", "The microphone isn't allowed. You can change that in the phone's settings.");
            afterMic = null;
        }
        fill();
    }

    private void open(Intent i) {
        try {
            startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (ActivityNotFoundException e) {
            // This phone has nothing to open it with.
        }
    }

    // ---------- full screen, always on ----------

    private void fill() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) fill();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
        fill();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        if (ears != null) ears.destroy();
        voice.shutdown();
        web.destroy();
        super.onDestroy();
    }

    /** The phone's Back goes one step back on the screen, never out of the app. */
    @Override
    public boolean onKeyUp(int code, KeyEvent event) {
        if (code != KeyEvent.KEYCODE_BACK) return super.onKeyUp(code, event);
        if (back.getVisibility() == View.VISIBLE) {
            if (web.canGoBack()) web.goBack();
            else web.loadUrl(START);
        } else if (loaded) {
            web.evaluateJavascript("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))", null);
        }
        return true;
    }

    @Override
    public boolean onKeyDown(int code, KeyEvent event) {
        return code == KeyEvent.KEYCODE_BACK || super.onKeyDown(code, event);
    }

    // ---------- hearing and speaking ----------

    private void heard(String kind, String text) {
        web.evaluateJavascript("window.homeHeard && homeHeard(" + JSONObject.quote(kind) + ", " + JSONObject.quote(text) + ")", null);
    }

    private void listen(String language) {
        if (!has(Manifest.permission.RECORD_AUDIO)) {
            afterMic = new String[] {language};
            requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC);
            return;
        }
        if (ears != null) ears.destroy();
        ears = SpeechRecognizer.createSpeechRecognizer(this);
        ears.setRecognitionListener(new Ears());
        ears.startListening(new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, language).putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            .putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName()));
    }

    private class Ears implements RecognitionListener {
        private String best(Bundle b) {
            ArrayList<String> l = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            return l == null || l.isEmpty() ? "" : l.get(0);
        }

        @Override
        public void onResults(Bundle b) {
            heard("done", best(b));
        }

        @Override
        public void onPartialResults(Bundle b) {
            if (!best(b).isEmpty()) heard("part", best(b));
        }

        @Override
        public void onError(int code) {
            boolean quiet = code == SpeechRecognizer.ERROR_NO_MATCH || code == SpeechRecognizer.ERROR_SPEECH_TIMEOUT;
            heard("error", quiet ? "" : code == SpeechRecognizer.ERROR_NETWORK || code == SpeechRecognizer.ERROR_NETWORK_TIMEOUT ? "Hearing you needs the internet, and it isn't answering" : "The phone's speech recognition isn't working");
        }

        @Override
        public void onReadyForSpeech(Bundle b) { }

        @Override
        public void onBeginningOfSpeech() { }

        @Override
        public void onRmsChanged(float v) { }

        @Override
        public void onBufferReceived(byte[] b) { }

        @Override
        public void onEndOfSpeech() { }

        @Override
        public void onEvent(int i, Bundle b) { }
    }

    private void speak(String text, String language) {
        voice.setLanguage(Locale.forLanguageTag(language));
        voice.speak(text, TextToSpeech.QUEUE_FLUSH, null, "home");
    }

    private ConsumerIrManager infrared() {
        ConsumerIrManager ir = (ConsumerIrManager) getSystemService(Context.CONSUMER_IR_SERVICE);
        return ir != null && ir.hasIrEmitter() ? ir : null;
    }

    /** What the page can ask of the phone. Only pages from this phone's own server are ever loaded. */
    class Shell {
        @JavascriptInterface
        public boolean canHear() {
            return SpeechRecognizer.isRecognitionAvailable(MainActivity.this);
        }

        @JavascriptInterface
        public void hear(final String language) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    listen(language);
                }
            });
        }

        @JavascriptInterface
        public void stopHearing() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (ears != null) ears.cancel();
                }
            });
        }

        @JavascriptInterface
        public void say(final String text, final String language) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (voiceReady) speak(text, language);
                    else toSay = new String[] {text, language};
                }
            });
        }

        @JavascriptInterface
        public void hush() {
            main.post(new Runnable() {
                @Override
                public void run() {
                    if (voiceReady) voice.stop();
                }
            });
        }

        /** 0 to 1, or -1 for the phone's own brightness. */
        @JavascriptInterface
        public void dim(final float level) {
            main.post(new Runnable() {
                @Override
                public void run() {
                    WindowManager.LayoutParams p = getWindow().getAttributes();
                    p.screenBrightness = level < 0 ? WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE : Math.max(0.01f, Math.min(1f, level));
                    getWindow().setAttributes(p);
                }
            });
        }

        @JavascriptInterface
        public boolean hasInfrared() {
            return infrared() != null;
        }

        /** Send a remote control's signal: how long it's on and off, in millionths of a second, separated by commas. */
        @JavascriptInterface
        public boolean sendInfrared(int frequency, String pattern) {
            ConsumerIrManager ir = infrared();
            if (ir == null) return false;
            try {
                List<Integer> l = new ArrayList<Integer>();
                for (String p : pattern.split(",")) l.add(Integer.parseInt(p.trim()));
                int[] signal = new int[l.size()];
                for (int i = 0; i < signal.length; i++) signal[i] = l.get(i);
                ir.transmit(frequency, signal);
                return true;
            } catch (RuntimeException e) {
                return false;
            }
        }

        /** The phone's own page for choosing its home app, or its settings. */
        @JavascriptInterface
        public void settings(String which) {
            open(new Intent("home".equals(which) ? Settings.ACTION_HOME_SETTINGS : Settings.ACTION_SETTINGS));
        }

        @JavascriptInterface
        public int version() {
            return 1;
        }
    }
}
