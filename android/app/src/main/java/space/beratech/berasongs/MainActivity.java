package space.beratech.berasongs;

import android.app.*;
import android.content.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.util.regex.*;

public class MainActivity extends Activity {
    public static MainActivity instance;
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private static final int FILE_REQ = 42;
    public static final String DEFAULT_URL = "https://bera-songs.vercel.app";

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        instance = this;
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF000000);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setUserAgentString(s.getUserAgentString() + " BeraSongs/1.3");
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        web.addJavascriptInterface(new Bridge(), "BeraAndroid");
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);

        final ProgressBar bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        bar.setMax(100);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView v, int p) {
                bar.setProgress(p);
                bar.setVisibility(p >= 100 ? View.GONE : View.VISIBLE);
            }
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
                if (fileCb != null) fileCb.onReceiveValue(null);
                fileCb = cb;
                Intent i = new Intent(Intent.ACTION_GET_CONTENT);
                i.setType("image/*");
                i.addCategory(Intent.CATEGORY_OPENABLE);
                try { startActivityForResult(Intent.createChooser(i, "Choose song-list image"), FILE_REQ); }
                catch (Exception e) { fileCb = null; return false; }
                return true;
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String url = r.getUrl().toString();
                String server = serverUrl();
                if (url.startsWith("file:") || url.startsWith(server) || url.contains("/api/stream/") || url.contains("/api/video/download/") || url.contains("/api/audiomack/download/") || url.contains("googlevideo.com")) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); } catch (Exception ignored) {}
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) Toast.makeText(MainActivity.this,"UI load error",Toast.LENGTH_SHORT).show();
            }
        });
        web.setDownloadListener((url, ua, cd, mime, len) -> {
            try {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                req.setMimeType(mime);
                String name = URLUtil.guessFileName(url, cd, mime);
                if (!name.contains(".")) name = name + (mime != null && mime.contains("video") ? ".mp4" : ".mp3");
                req.setTitle(name);
                req.setDescription("Bera Songs download");
                req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
                Toast.makeText(this, "Downloading " + name, Toast.LENGTH_SHORT).show();
            } catch (Exception e) {
                Toast.makeText(this, "Download failed", Toast.LENGTH_SHORT).show();
            }
        });
        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        FrameLayout.LayoutParams bp = new FrameLayout.LayoutParams(-1, 6);
        bp.gravity = Gravity.TOP;
        root.addView(bar, bp);
        setContentView(root);
        web.loadUrl("file:///android_asset/index.html"); // UI bundled in APK; API calls go to serverUrl()
    }

    public class Bridge {
        @JavascriptInterface public String serverUrl() { return MainActivity.this.serverUrl(); }
        @JavascriptInterface public void setServer(String u) {
            getSharedPreferences("bera", MODE_PRIVATE).edit().putString("server", u).apply();
        }
        @JavascriptInterface public void nowPlaying(String title, String artist, String art, boolean playing, double pos, double dur) {
            try {
                Intent i = new Intent(MainActivity.this, PlaybackService.class).setAction("update");
                i.putExtra("title", title); i.putExtra("artist", artist); i.putExtra("art", art);
                i.putExtra("playing", playing);
                i.putExtra("pos", (long) (pos * 1000)); i.putExtra("dur", (long) (dur * 1000));
                if (Build.VERSION.SDK_INT >= 26) startForegroundService(i); else startService(i);
            } catch (Exception ignored) {}
        }

        // Instant direct stream from the phone itself: YouTube bot-walls datacenter
        // IPs (Vercel) but trusts the phone's mobile/residential IP. Resolve the
        // googlevideo audio URL on-device (VISIONOS client + visitorData), hand it
        // to the UI, which plays it directly. Falls back to server stream on failure.
        private static String visitorData=null;
        private String httpPost(String url,String body,String ua,String visitor) throws Exception {
            HttpURLConnection c=(HttpURLConnection)new URL(url).openConnection();
            c.setRequestMethod("POST"); c.setDoOutput(true);
            c.setConnectTimeout(8000); c.setReadTimeout(10000);
            c.setRequestProperty("Content-Type","application/json");
            c.setRequestProperty("User-Agent",ua);
            if(visitor!=null)c.setRequestProperty("X-Goog-Visitor-Id",visitor);
            try(OutputStream o=c.getOutputStream()){o.write(body.getBytes("UTF-8"));}
            InputStream in=c.getResponseCode()<400?c.getInputStream():c.getErrorStream();
            if(in==null)return "";
            ByteArrayOutputStream b=new ByteArrayOutputStream(); byte[] buf=new byte[8192]; int n;
            while((n=in.read(buf))>0)b.write(buf,0,n);
            return b.toString("UTF-8");
        }
        private String resolveDirectUrl(String videoId) throws Exception {
            String visUa="com.google.ios.youtube/20.10.4 (RealityDevice14,1; U; CPU visionOS 2_0_1 like Mac OS X;)";
            for(int attempt=0;attempt<2;attempt++){
                if(visitorData==null||attempt>0){
                    String sr=httpPost("https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
                      "{\"context\":{\"client\":{\"clientName\":\"WEB_REMIX\",\"clientVersion\":\"1.20250310.01.00\",\"hl\":\"en\",\"gl\":\"US\"}},\"query\":\"song\"}",
                      "Mozilla/5.0",null);
                    Matcher vm=Pattern.compile("\"visitorData\":\"([^\"]+)\"").matcher(sr);
                    if(!vm.find())throw new Exception("no visitorData");
                    visitorData=vm.group(1);
                }
                String body="{\"context\":{\"client\":{\"clientName\":\"VISIONOS\",\"clientVersion\":\"1.02\",\"deviceMake\":\"Apple\",\"deviceModel\":\"RealityDevice14,1\",\"osName\":\"visionOS\",\"osVersion\":\"2.0.1.21N301\",\"hl\":\"en\",\"gl\":\"US\",\"utcOffsetMinutes\":0}},\"videoId\":\""+videoId+"\",\"contentCheckOk\":true,\"racyCheckOk\":true}";
                String pr=httpPost("https://music.youtube.com/youtubei/v1/player?prettyPrint=false",body,visUa,visitorData);
                // find itag 140 (m4a) audio format URL; fall back to any audio format
                String fallback=null;
                Matcher fm=Pattern.compile("\"itag\":(\d+),\"url\":\"([^\"]+)\",\"mimeType\":\"audio/").matcher(pr);
                while(fm.find()){
                    String u=fm.group(2).replace("\\u0026","&").replace("\\/","/");
                    if(fm.group(1).equals("140"))return u;
                    if(fallback==null)fallback=u;
                }
                if(fallback!=null)return fallback;
                visitorData=null; // stale: refresh once
            }
            throw new Exception("direct resolve failed");
        }
        @JavascriptInterface public void resolveStream(final String videoId, final String token) {
            new Thread(()->{
                String url=null;
                try{ url=resolveDirectUrl(videoId); }catch(Exception ignored){}
                final String js="window.__beraDirect&&window.__beraDirect('"+token+"',"+(url==null?"null":"'"+url.replace("'","%27")+"'")+");";
                runOnUiThread(()->web.evaluateJavascript(js,null));
            }).start();
        }
        @JavascriptInterface public void download(String url, String filename) {
            runOnUiThread(() -> {
                try {
                    String name = filename.replaceAll("[^\\w \\-.()]", "").trim();
                    if (name.isEmpty()) name = "song.mp3";
                    DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                    req.setTitle(name);
                    req.setDescription("Bera Songs");
                    req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
                    req.setAllowedOverMetered(true);
                    ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(req);
                    Toast.makeText(MainActivity.this, "Downloading " + name, Toast.LENGTH_LONG).show();
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Download failed: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }
    }

    String serverUrl() {
        return getSharedPreferences("bera", MODE_PRIVATE).getString("server", DEFAULT_URL);
    }

    void showServerDialog(String msg) {
        final EditText input = new EditText(this);
        input.setText(serverUrl());
        input.setHint("https://your-server");
        new AlertDialog.Builder(this)
            .setTitle("Bera Songs server")
            .setMessage(msg)
            .setView(input)
            .setPositiveButton("Save & reload", (d, w) -> {
                String u = input.getText().toString().trim().replaceAll("/+$", "");
                if (!u.startsWith("http")) u = "https://" + u;
                getSharedPreferences("bera", MODE_PRIVATE).edit().putString("server", u).apply();
                web.loadUrl("file:///android_asset/index.html");
            })
            .setNegativeButton("Cancel", null)
            .show();
    }

    public void mediaCommand(String c) {
        String js;
        if (c.equals("play")) js = "document.querySelector('audio')&&document.querySelector('audio').play()";
        else if (c.equals("pause")) js = "document.querySelector('audio')&&document.querySelector('audio').pause()";
        else if (c.equals("next")) js = "typeof nextTrack==='function'&&nextTrack()";
        else if (c.equals("prev")) js = "typeof prevTrack==='function'&&prevTrack()";
        else if (c.startsWith("seek:")) js = "document.querySelector('audio').currentTime=" + c.substring(5);
        else js = "typeof togglePlay==='function'&&togglePlay()";
        runOnUiThread(() -> web.evaluateJavascript(js, null));
    }
    public void togglePlay() { mediaCommand("toggle"); }
    public void togglePlayOld() {
        runOnUiThread(() -> web.evaluateJavascript(
            "(function(){var a=document.querySelector('audio');if(a){a.paused?a.play():a.pause();}})()", null));
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == FILE_REQ && fileCb != null) {
            Uri[] result = null;
            if (res == RESULT_OK && data != null && data.getData() != null) result = new Uri[]{data.getData()};
            fileCb.onReceiveValue(result);
            fileCb = null;
        }
    }

    @Override public boolean onCreateOptionsMenu(Menu m) {
        m.add(0, 1, 0, "Server address");
        m.add(0, 2, 0, "Reload");
        return true;
    }
    @Override public boolean onOptionsItemSelected(MenuItem i) {
        if (i.getItemId() == 1) showServerDialog("Bera Songs server address:");
        else if (i.getItemId() == 2) web.loadUrl("file:///android_asset/index.html");
        return true;
    }
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }
    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); web.saveState(out); }
    // Do not pause WebView in background: keeps music playing like Spotify.
    @Override protected void onDestroy() { if (instance == this) instance = null; super.onDestroy(); }
}
