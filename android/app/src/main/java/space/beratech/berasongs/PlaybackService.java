package space.beratech.berasongs;

import android.app.*;
import android.content.*;
import android.os.*;

public class PlaybackService extends Service {
    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && "toggle".equals(intent.getAction())) {
            if (MainActivity.instance != null) MainActivity.instance.togglePlay();
            return START_STICKY;
        }
        String ch = "bera_playback";
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26)
            nm.createNotificationChannel(new NotificationChannel(ch, "Bera Songs playback", NotificationManager.IMPORTANCE_LOW));
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent openPi = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE);
        Intent toggle = new Intent(this, PlaybackService.class).setAction("toggle");
        PendingIntent togglePi = PendingIntent.getService(this, 1, toggle, PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, ch)
            .setContentTitle("Bera Songs")
            .setContentText("Music playing — tap to open")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentIntent(openPi)
            .setOngoing(true)
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_pause, "Play/Pause", togglePi).build())
            .build();
        try {
            if (Build.VERSION.SDK_INT >= 29)
                startForeground(1, n, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            else startForeground(1, n);
        } catch (Exception ignored) {}
        return START_STICKY;
    }
}
