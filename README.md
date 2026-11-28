# Server Farm

**Gerçekçi bir veri merkezi simülasyonu. Tarayıcıda çalışır, kurulum gerektirmez.**
*A realistic data center simulator that runs in your browser. Turkish and English UI.*

**▶ Oyna / Play:** https://velitunahanbay.github.io/server-farm/

![Server Farm](ekran-goruntusu.png)

## Türkçe

Bir colocation veri merkezi işletiyorsun. Müşteriler senden kW cinsinden kapasite kiralar, sen de güç ve soğutma zincirini kesintisiz çalıştırırsın.

- **Beyaz alan:** 6 kW standart, 15 kW yüksek yoğunluk ve 40 kW GPU rafları. Soğutma için CRAH (120 kW), in-row (40 kW) ve sıvı soğutmalı GPU rafları için CDU (350 kW) kullanılır. Her rafın ısısı menzildeki ünitelere paylaştırılır, giriş sıcaklığı ASHRAE bantlarına göre izlenir (18–27 °C önerilen, 35 °C'de kapanma).
- **Tek hat şeması:** Şebeke (MVA) → trafo → ATS/jeneratör → UPS → A/B dağıtım → IT. Her alt sistem için canlı yük ve N / N+1 / 2N yedeklilik gösterilir. Tasarım seviyesi (Tier I–IV) tahmini olarak hesaplanır.
- **Soğutma zinciri:** Dış sıcaklığa bağlı COP'li chiller'lar, free cooling, termal depo ve koridor muhafazası.
- **Metrikler:** canlı ve 12 aylık PUE, 365 günlük kullanılabilirlik, aylık kâr-zarar, üç zamanlı elektrik tarifesi.
- **Olaylar:** şebeke kesintileri, jeneratörün çalışmaması, MTBF'ye dayalı arızalar, sıcak hava dalgaları, elektrik zamları. SLA altında kalan aylarda iade ödenir.
- **Hedef:** 2 MW kiralanmış kapasite ve son 365 günde ≥ %99,99 kullanılabilirlik.

Rakamlar sektör ortalamalarına dayalı tahminlerdir. Oyun eğitim ve eğlence amaçlıdır.

## English

You run a colocation data center. Customers lease capacity in kW; you keep the power and cooling chain running without interruption.

- **White space:** 6 kW standard, 15 kW high-density and 40 kW GPU racks; CRAH (120 kW), in-row (40 kW) and CDU (350 kW, liquid) cooling. Rack heat is shared among units in reach, and inlet temperature is tracked against ASHRAE bands.
- **One-line diagram:** utility → transformers → ATS/generators → UPS → A/B distribution → IT, with live load and N / N+1 / 2N redundancy per subsystem, and an estimated design tier.
- **Cooling chain:** chillers with outside-temperature-dependent COP, free cooling, thermal storage and aisle containment.
- **Metrics:** live and 12-month PUE, 365-day availability, monthly P&L, time-of-use energy pricing.
- **Events:** utility outages, generator fail-to-start, MTBF-based failures, heat waves, energy price hikes, SLA credits.
- **Goal:** 2 MW leased with ≥ 99.99% availability over the last 365 days.

Figures are estimates based on industry averages; the game is for learning and fun.
