package com.example.sofy;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

/**
 * 安卓壳：界面都是网页，这里只挂上我们自己写的两个原生插件（npm 装的插件 Capacitor 自己找得到）。
 * SofyShell：桌面小组件、写进系统日历、别的 App 分享进来；SofyHealth：读 Health Connect 推给后端。
 */
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SofyShellPlugin.class);
        registerPlugin(SofyHealthPlugin.class);
        registerPlugin(SofyNotifyPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
