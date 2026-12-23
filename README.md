# Michael'ın Salonu 🃏🀄

Tarayıcıda (ve Android uygulamasında) arkadaşlarınla ya da botlarla oynanan kart ve taş oyunları:

- **👑 Papaz Kaçtı** – 2-8 kişi. Papaz en son kimde kalırsa kaybeder.
- **🀄 Okey** – 4 kişi, eksik koltuklara bot oturur. Eşli (takımlı) oynanabilir.
- **🂡 Pişti** – 2-4 kişi, 52 kart. Eşli (takımlı) oynanabilir.
- **🌸 Bloom** – 2-6 kişi, 7 kart, açılan kartın rengindeki Aslar joker. En az puan kazanır.

**Oyna:** https://teamofavci-boop.github.io/michaelin-salonu/

**Android uygulaması (APK):** https://github.com/teamofavci-boop/michaelin-salonu/releases/latest/download/michaelin-salonu.apk

## Özellikler
- Oda kur → davet bağlantısını WhatsApp / SMS / telefonun paylaş menüsüyle gönder
- Yönetici istediği kadar bot ekler; **çevrim dışı** sadece botlarla oynanabilir
- Her oyunda alttan **🤖 Otomatik oyna** seçeneği
- Okey ve Pişti'de koltuk seçimi; karşılıklı oturanlar takım olur (1-3 / 2-4)
- Oyun bazında skor tablosu, emoji sohbeti, animasyonlar
- Papaz kimde kalırsa o eldeki papaz kartı dönerek ekranına çarpar: "PAPAZ SENDE KALDI!"

## Teknik
Sunucusuz: odayı kuran oyuncunun tarayıcısı oyunu yönetir, diğerleri [PeerJS](https://peerjs.com) (WebRTC) ile bağlanır.
GitHub Pages'te yayınlanır. `android/` klasörü sayfayı açan küçük bir WebView kabuğudur; GitHub Actions APK'yi derleyip Releases'a koyar,
oyun güncellemeleri APK'yi yenilemeden gelir.
