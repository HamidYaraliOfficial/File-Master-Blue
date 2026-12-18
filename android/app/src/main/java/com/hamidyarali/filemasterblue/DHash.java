package com.hamidyarali.filemasterblue;

/** 64-bit difference hash (dHash) for visually similar image detection. */
final class DHash {
    private DHash() {}

    static int gray(int argb) {
        int r = (argb >> 16) & 255, g = (argb >> 8) & 255, b = argb & 255;
        return (r * 299 + g * 587 + b * 114) / 1000;
    }

    /** @param g 9 columns x 8 rows of luminance values, row-major (72 values). */
    static long hash(int[] g) {
        long h = 0;
        for (int y = 0; y < 8; y++)
            for (int x = 0; x < 8; x++)
                h = (h << 1) | (g[y * 9 + x] > g[y * 9 + x + 1] ? 1 : 0);
        return h;
    }

    static int dist(long a, long b) { return Long.bitCount(a ^ b); }
}
