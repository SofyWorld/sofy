package com.example.sofy;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/**
 * Health Connect 要每个读数据的 App 说明怎么用这些数据：他在 Health Connect 里点 Sofy 的「隐私权政策」时打开这里，
 * 直接转去网站上的隐私说明，自己不画界面（Theme.NoDisplay，开了就关）。
 */
public class HealthPrivacyActivity extends Activity {

    private static final String PRIVACY_URL = "https://example.com/privacy";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(PRIVACY_URL)));
        } catch (ActivityNotFoundException e) {
            // 手机上没有浏览器：什么都不做。
        }
        finish();
    }
}
