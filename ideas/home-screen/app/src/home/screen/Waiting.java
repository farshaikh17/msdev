package home.screen;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.format.DateFormat;
import android.view.View;

import java.util.Date;

/** A plain clock while the home's server starts, so the screen is useful from the first second. */
class Waiting extends View {
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);

    Waiting(Context c) {
        super(c);
        setBackgroundColor(Color.BLACK);
        paint.setTextAlign(Paint.Align.CENTER);
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float w = getWidth(), h = getHeight();
        paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        paint.setColor(0xffdbe4f4);
        paint.setTextSize(Math.min(h * 0.5f, w * 0.3f));
        canvas.drawText(DateFormat.getTimeFormat(getContext()).format(new Date()).replaceAll("[^0-9:.]", ""), w / 2, h * 0.58f, paint);
        paint.setColor(0xff8b95aa);
        paint.setTextSize(Math.min(h, w) * 0.05f);
        canvas.drawText("Your home is starting. This takes a minute or two.", w / 2, h * 0.76f, paint);
        if (getVisibility() == VISIBLE) postInvalidateDelayed(5000);
    }
}
