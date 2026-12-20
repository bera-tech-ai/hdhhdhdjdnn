package space.beratech.berasongs;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.media.*;
import android.media.session.*;
import android.os.*;
import java.io.*;
import java.net.*;

public class PlaybackService extends Service {
    private MediaSession session;
    private String title = "Bera Songs", artist = "Tap to open", artUrl = "";
    private boolean playing = false;
    private Bitmap art;
    private long posMs = 0, durMs = 0;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public void onCreate() {
        super.onCreate();
        session = new MediaSession(this, "BeraSongs");
        session.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { cmd("play"); }
            @Override public void onPause() { cmd("pause"); }
            @Override public void onSkipToNext() { cmd("next"); }
            @Override public void onSkipToPrevious() { cmd("prev"); }
            @Override public void onSeekTo(long p) { cmd("seek:" + (p / 1000)); }
            @Override public void onStop() { cmd("pause"); }
        });
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setActive(true);
    }
    private void cmd(String c) { if (MainActivity.instance != null) MainActivity.instance.mediaCommand(c); }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            String a = intent.getAction();
            if ("toggle".equals(a)) { cmd("toggle"); return START_STICKY; }
            if ("next".equals(a)) { cmd("next"); return START_STICKY; }
            if ("prev".equals(a)) { cmd("prev"); return START_STICKY; }
            if ("update".equals(a)) {
                title = intent.getStringExtra("title"); if (title == null) title = "Bera Songs";
                artist = intent.getStringExtra("artist"); if (artist == null) artist = "";
                String newArt = intent.getStringExtra("art");
                playing = intent.getBooleanExtra("playing", playing);
                posMs = intent.getLongExtra("pos", posMs);
                durMs = intent.getLongExtra("dur", durMs);
                if (newArt != null && !newArt.equals(artUrl)) { artUrl = newArt; loadArt(newArt); }
            }
        }
        show();
        return START_STICKY;
    }

    private void loadArt(String url) {
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(8000); c.setReadTimeout(8000);
                try (InputStream in = c.getInputStream()) { art = BitmapFactory.decodeStream(in); }
                if (art != null) show();
            } catch (Exception ignored) {}
        }).start();
    }

    private PendingIntent pi(String action, int code) {
        Intent i = new Intent(this, PlaybackService.class).setAction(action);
        return PendingIntent.getService(this, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private void show() {
        MediaMetadata.Builder mb = new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, artist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, "Bera Songs");
        if (durMs > 0) mb.putLong(MediaMetadata.METADATA_KEY_DURATION, durMs);
        if (art != null) { mb.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, art); mb.putBitmap(MediaMetadata.METADATA_KEY_ART, art); }
        session.setMetadata(mb.build());
        session.setPlaybackState(new PlaybackState.Builder()
            .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE
                | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_SEEK_TO)
            .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, posMs, playing ? 1f : 0f)
            .build());

        String ch = "bera_playback";
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(ch, "Bera Songs playback", NotificationManager.IMPORTANCE_LOW));
        Intent open = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = new Notification.Builder(this, ch)
            .setContentTitle(title)
            .setContentText(artist.isEmpty() ? "Bera Songs" : artist)
            .setSubText("Bera Songs")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentIntent(openPi)
            .setOngoing(playing)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setShowWhen(false)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "Previous", pi("prev", 2)).build())
            .addAction(new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "Pause" : "Play", pi("toggle", 1)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "Next", pi("next", 3)).build())
            .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2));
        if (art != null) b.setLargeIcon(art);
        try {
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(1, b.build(), android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(1, b.build());
        } catch (Exception e) {
            try { nm.notify(1, b.build()); } catch (Exception ignored) {}
        }
    }

    @Override public void onDestroy() {
        if (session != null) { session.setActive(false); session.release(); }
        super.onDestroy();
    }
}
