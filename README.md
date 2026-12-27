# Verlauf des Zählers

`verlauf.csv` enthält je Zeile einen Zeitpunkt (Weltzeit) und wie oft jede Zähldatei des Releases `zaehler` bis dahin geladen wurde. Geschrieben wird sie vom Workflow „Zähler“, gelesen von `tidewar/stats.html`.

Fällt eine Zahl, wurde die Datei neu angelegt und zählt wieder von null. Die Gesamtzahl ist deshalb die Summe der Zuwächse, nicht die letzte Zeile.

Dieser Zweig gehört nicht zu `main`: nicht zusammenführen, nicht löschen.
