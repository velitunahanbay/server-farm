# Sunucu Çiftliği

Tarayıcıda oynanan, özgün bir veri merkezi yönetim oyunu. Kurulum gerektirmez.

**Hemen oyna:** https://velitunahanbay.github.io/server-farm/

*Server Farm is an original browser-based data center management game (Turkish UI). Play it at the link above.*

![Oyun ekranı](ekran-goruntusu.png)

İlk açılışta adım adım bir eğitim seni yönlendirir. Daha sonra tekrar izlemek için **Nasıl oynanır? → Eğitimi baştan izle**.

## Oynanış

- **Sunucu rafı** işlem kapasitesi üretir, elektrik tüketir ve ısınır.
- **Soğutucu** çevresindeki 3×3 alanı soğutur. 45°C üstündeki raflar kapanır, 58°C üstünde bozulabilir.
- **Trafo** +20 kW güç ekler (başlangıçta şebekeden 10 kW gelir).
- **Jeneratör** yalnızca şebeke kesintisinde devreye girer.
- Müşteri tekliflerini kabul et, kapasiteni yetiştir. Hizmet seviyesi düşerse itibar erir; yüksek itibar büyük müşterileri getirir.
- Rastgele olaylar: sıcak hava dalgası, şebeke kesintisi, trafik patlaması, elektrik zammı, donanım arızası.

**Kazanmak:** 50.000 ₺ biriktir. **Kaybetmek:** 3.000 ₺'den fazla borç ya da sıfır itibar.

Kısayollar: `1`–`4` inşa, `U` yükselt, `R` onar, `S` sat, `I` incele, `H` ısı haritası, `Boşluk` duraklat.

Oyun her oyun günü sonunda tarayıcıya otomatik kaydedilir.

## GitHub Pages'te yayınlama

1. Bu klasördeki dosyaları bir GitHub deposunun kök dizinine koy.
2. Depoda **Settings → Pages → Build and deployment** altında kaynak olarak `main` dalını ve `/ (root)` klasörünü seç.
3. Birkaç dakika sonra oyun `https://<kullanıcı-adı>.github.io/<depo-adı>/` adresinde açılır.

## Lisans

Tüm hakları saklıdır.
