package app.wasl.chat;

import android.os.Bundle;
import android.view.View;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    registerPlugin(ApkUpdaterPlugin.class);
    super.onCreate(savedInstanceState);
    // Native feel: no rubber-band / edge glow when the web layer is dragged
    // past its edges, and no horizontal pan of the whole screen.
    getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
    getBridge().getWebView().setHorizontalScrollBarEnabled(false);
  }
}
