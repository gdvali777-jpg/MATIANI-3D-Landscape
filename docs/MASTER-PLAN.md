# Matiani site

The model uses the OpenStreetMap building outline of Matiani (way 1470074829) on Akaki Tsereteli Ave, opposite the Didube Church of the Virgin Mary.

- Origin: centroid of the outline at 41.72937835, 44.787226875.
- The tower is turned −64.7° (`ROT`), so its long side follows the outline (bearing 154.7°) along Tsereteli Ave.
- The floor plate is drawn from the public biograpi.ge floor drawing (`scripts/build-matiani-data.py`), projected from its axonometric view (axes 28° and 128°) onto plan axes and scaled by the published apartment areas: about 60.5 × 22.4 m.
- The podium (floors −1 to 5: commercial, parking and offices) follows the OSM outline up to the +28.40 m terrace. Floor 6 starts there, 3.30 m a floor, up to floor 29.
- The site boundary is the outline buffered by 4 m.

Context (buildings, roads, green, rail, trees) is an Overpass extract:

```
[out:json][timeout:90];
(
  way(around:720,41.7294,44.7872)[building];
  way(around:720,41.7294,44.7872)[highway];
  way(around:720,41.7294,44.7872)[leisure];
  way(around:720,41.7294,44.7872)[landuse];
  way(around:720,41.7294,44.7872)[natural];
  way(around:720,41.7294,44.7872)[railway];
  node(around:900,41.7294,44.7872)[amenity];
  node(around:900,41.7294,44.7872)[shop];
  node(around:900,41.7294,44.7872)[railway=station];
  node(around:900,41.7294,44.7872)[highway=bus_stop];
);
out geom;
```

`scripts/prep-matiani-context.py` turns it into `public/data/context.json`.
