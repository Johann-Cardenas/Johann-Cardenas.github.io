// Cities of the West, added 2026-12-26.
import { R } from './kit.mjs';
export const CITIES = [
  { id: 'phoenix', name: 'Phoenix', st: 'AZ', hub: 'Tempe Beach Park', run: [
    R('tempe-town-lake', 'Tempe Town Lake', 'A lap of the lake over two bridges', 'Sunrise or after dark: it is lit', 'No shade. Dangerous heat from June to September after 7 am.', 'Valley Metro Rail to Mill Avenue', `
Tempe Beach Park | 33.4308,-111.9425 | Lawns by the old mill
Tempe Center for the Arts | 33.4318,-111.9487 | Lake bridge with colored lights
Tempe Town Lake Marina | 33.4342,-111.9328 | Rowing crews
Hayden Butte | 33.4280,-111.9360 | The hill with the A above the stadium`, [0, 1, 2, 3, 0]),
    R('papago-park', 'Papago Park', 'Red rocks, cactus and a hole with a view', 'Winter, at sunset', 'Rocky dirt in places. Carry water all year.', 'Bus 1 or the garden shuttle; free lots', `
Desert Botanical Garden | 33.4617,-111.9447 | Thousands of cactus species
Hole-in-the-Rock | 33.4565,-111.9450 | Short climb to a natural window
Hunt’s Tomb | 33.4520,-111.9443 | White pyramid of a governor
Papago Park | 33.4640,-111.9560 | Paths between the buttes`, [0, 1, 2, 3, 0]),
    R('old-town-scottsdale', 'Old Town Scottsdale and the Canal', 'Galleries, a bridge by Soleri and the canal bank', 'Mornings, October to April', 'Flat. The canal bank is dirt.', 'Free trolley in Old Town', `
Scottsdale Civic Center | 33.4925,-111.9235 | LOVE statue and lawns
Soleri Bridge | 33.5000,-111.9280 | Bridge that marks the sun at noon
Arizona Canal | 33.4990,-111.9500 | Water from the Salt River
Arcadia | 33.4960,-111.9700 | Old citrus groves below Camelback, turn back`, 'ob'),
  ], ride: [
    R('indian-bend-wash', 'Indian Bend Wash Greenbelt', 'Parks and lakes that double as a flood channel', 'October to April, mornings', 'Closed when the wash floods. Watch for golf balls.', 'Valley Metro Rail to Mill Avenue', `
Tempe Beach Park | 33.4308,-111.9425 | Lawns by the old mill
Eldorado Park | 33.4760,-111.9130 | Lake and skate park
Chaparral Park | 33.5168,-111.9074 | Lake with water and restrooms
McCormick-Stillman Railroad Park | 33.5370,-111.9225 | Small trains, near the trail
Mountain View Park | 33.5709,-111.8959 | Turn back in the shade`, [0, [33.4440, -111.9218], [33.4516, -111.9130], 1, 2, 3, -4, 3, 2, 1, [33.4516, -111.9130], [33.4440, -111.9218], 0]),
    R('south-mountain', 'South Mountain to Dobbins Lookout', 'The climb of Phoenix, with the whole valley below', 'Sunrise. Some Sundays the road closes to cars', '350 m climb at 5 percent. Cars share the road: lights on. No water at the top.', 'By car, or light rail to Baseline/Central', `
Baseline Road | 33.3775,-112.0735 | Light rail stop at Central Avenue
South Mountain Park | 33.3578,-112.0731 | Largest city park of its kind, with stone buildings
Gila Valley Lookout | 33.3327,-112.0851 | View to the south
Dobbins Lookout | 33.3455,-112.0590 | Stone shelter, 710 m high, turn back`, [0, 1, [33.3524, -112.0771], 2, [33.3323, -112.0701], [33.3408, -112.0621], -3, [33.3408, -112.0621], [33.3323, -112.0701], 2, [33.3524, -112.0771], 1, 0]),
  ] },
  { id: 'tucson', name: 'Tucson', st: 'AZ', hub: 'University of Arizona', run: [
    R('university-downtown', 'The University, Fourth Avenue and Downtown', 'Campus palms, murals and adobe streets', 'Mornings, October to April', 'City sidewalks. Follow the streetcar line.', 'Sun Link streetcar to the university', `
Old Main | 32.2318,-110.9535 | The first building, from 1891
Fourth Avenue | 32.2270,-110.9655 | Shops and murals
Hotel Congress | 32.2225,-110.9665 | Dillinger’s gang was found here in 1934
Barrio Viejo | 32.2140,-110.9710 | Colorful adobe houses
Presidio San Agustín | 32.2240,-110.9750 | Fort where the city began`),
    R('sabino-canyon', 'Sabino Canyon', 'A canyon road without cars, bridge after bridge', 'Sunrise, before the shuttle starts', '200 m climb on pavement. Water runs over the bridges after rain. Parking fee. Look up the alerts of Coronado National Forest first.', 'By car: visitor center lot', `
Sabino Canyon Visitor Center | 32.3100,-110.8225 | Last water
Mouth of the canyon | 32.3225,-110.8106 | The walls close in, with the creek below
Sabino Canyon Road | 32.3292,-110.7986 | Saguaros on the walls
Upper Sabino Canyon | 32.3435,-110.7808 | End of the road, turn back`, [0, [32.3148, -110.8180], [32.3234, -110.8092], [32.3250, -110.8056], 2, [32.3364, -110.7874], [32.3405, -110.7837], -3, [32.3405, -110.7837], [32.3364, -110.7874], 2, [32.3250, -110.8056], [32.3234, -110.8092], [32.3148, -110.8180], 0]),
    R('rillito', 'Rillito River Park', 'The river path under the mountains', 'Sunrise, all year', 'Paved, with a soft path beside it. No shade.', 'By car: lots at Brandi Fenton Park', `
Brandi Fenton Memorial Park | 32.2741,-110.9192 | Water, restrooms and horses
Rillito River Park | 32.2790,-110.9250 | Dry river, big sky
Rillito Park Racetrack | 32.2905,-110.9566 | Farmers market on Sundays, turn back`, 'ob'),
  ], ride: [
    R('the-loop', 'The Loop: Rillito and Santa Cruz', 'Two rivers on one of the longest car-free networks', 'October to April, mornings', 'No shade. Underpasses close when the rivers run.', 'By car: lots at Rillito Park', `
Rillito Park Racetrack | 32.2905,-110.9566 | Start by the racetrack, with a farmers market on Sundays
Santa Cruz River Park | 32.3050,-111.0500 | Where the two rivers meet
Mercado San Agustín | 32.2215,-110.9870 | Mexican bakery and coffee, turn back`, 'ob'),
    R('saguaro-east', 'Cactus Forest Drive, Two Laps', 'Up and down through a forest of saguaros', 'Weekday mornings, October to April', 'One-way road with short steep hills and tight turns. Slow cars. Entry fee.', 'By car: park visitor center', `
Rincon Mountain Visitor Center | 32.1802,-110.7365 | Water, maps and restrooms
Loma Verde | 32.2035,-110.7098 | Trailhead in tall saguaros
Javelina Rocks | 32.1672,-110.7250 | Sunset rocks on the way back`, [0, [32.1954, -110.7342], [32.2029, -110.7306], [32.1996, -110.7218], 1, [32.1888, -110.7091], [32.1741, -110.7169], 2, 0, [32.1954, -110.7342], [32.2029, -110.7306], [32.1996, -110.7218], 1, [32.1888, -110.7091], [32.1741, -110.7169], 2, 0]),
  ] },
  { id: 'albuquerque', name: 'Albuquerque', st: 'NM', hub: 'Old Town Plaza', run: [
    R('old-town-bosque', 'Old Town and the Bosque', 'The old plaza, ponds and river cottonwoods', 'October, when the leaves turn gold', 'Paved. The city lies at 1500 m: start slowly.', 'ART bus to Old Town', `
Old Town Plaza | 35.0964,-106.6697 | Adobe church from 1793
Tingley Beach | 35.0870,-106.6760 | Fishing ponds from the 1930s
National Hispanic Cultural Center | 35.0690,-106.6570 | Plaza and murals
Albuquerque BioPark | 35.0935,-106.6830 | Garden and aquarium`),
    R('unm-nob-hill', 'The University and Nob Hill', 'Pueblo architecture and Route 66 neon', 'Evenings, with the signs on', 'City sidewalks, slightly uphill to the east.', 'ART bus to UNM', `
UNM Duck Pond | 35.0850,-106.6210 | Water and shade on campus
Zimmerman Library | 35.0843,-106.6190 | Pueblo style by John Gaw Meem
Nob Hill | 35.0795,-106.6050 | Shops and old motels
Roosevelt Park | 35.0764,-106.6322 | Green bowl from the 1930s`),
    R('rio-grande', 'Rio Grande Nature Center', 'Cranes, ditches and the car-free river trail', 'November to February, for the cranes', 'Flat. Paved trail with dirt beside it.', 'By car: lot on Candelaria Road', `
Rio Grande Nature Center State Park | 35.1300,-106.6830 | Pond with turtles and geese
Paseo del Bosque Trail | 35.1380,-106.6800 | Under the cottonwoods
Montaño Bridge | 35.1450,-106.6790 | View over the river
Los Poblanos Open Space | 35.1510,-106.6690 | Fields full of cranes in winter`, [0, 1, 2, 3, 2, 0]),
  ], ride: [
    R('paseo-del-bosque', 'Paseo del Bosque', 'The river trail without a single street crossing', 'October, for the cottonwoods', 'Some root bumps. Wind in spring.', 'ART bus to Old Town', `
Old Town Plaza | 35.0964,-106.6697 | Adobe church from 1793
Rio Grande Nature Center State Park | 35.1300,-106.6830 | Pond with turtles and geese
Alameda Open Space | 35.1960,-106.6420 | North end, with water nearby
Tingley Beach | 35.0870,-106.6760 | Fishing ponds and coffee`, [0, 1, -2, 1, 3, 0]),
    R('valley-heights', 'Valley and Heights Loop', 'River trail, desert path and the university', 'Mornings, before the wind', 'A long gentle climb to the east. Some traffic near the university.', 'ART bus to Old Town', `
Old Town Plaza | 35.0964,-106.6697 | Adobe church from 1793
Rio Grande Nature Center State Park | 35.1300,-106.6830 | Pond with turtles and geese
Paseo del Norte Bridge | 35.1790,-106.6550 | Path over the river road
North Diversion Channel Trail | 35.1450,-106.6020 | Desert path with mountain views
UNM Duck Pond | 35.0850,-106.6210 | Water and shade on campus`),
  ] },
  { id: 'colorado-springs', name: 'Colorado Springs', st: 'CO', hub: 'Garden of the Gods', terrain: 'steep', run: [
    R('garden-of-the-gods', 'Garden of the Gods', 'Red rock towers with Pikes Peak behind', 'Sunrise, before the cars', 'Hilly, at 1950 m. Paved in the middle, dirt around it.', 'By car: lot at the visitor center', `
Garden of the Gods Visitor Center | 38.8785,-104.8700 | Water, maps and the best photo
Central Garden | 38.8784,-104.8803 | Look up: the Kissing Camels arch on North Gateway Rock
Siamese Twins | 38.8699,-104.8885 | Window to Pikes Peak
Balanced Rock | 38.8650,-104.8985 | 700 tons on a small foot
Rock Ledge Ranch | 38.8735,-104.8720 | Farm from the 1800s`),
    R('monument-valley-park', 'Monument Valley Park and Old North End', 'Creek paths and Victorian houses', 'Any morning', 'Fine gravel and quiet sidewalks. Stay on the main path after dark.', 'Buses downtown, 1 km away', `
Monument Valley Park | 38.8420,-104.8285 | Gift of the city’s founder, from 1907
Colorado College | 38.8475,-104.8240 | Campus with old elms
Old North End | 38.8590,-104.8220 | Mansions of the gold boom
Monument Creek | 38.8605,-104.8259 | North end of the creek path`, [0, 3, 2, 1, 0]),
    R('red-rock-canyon', 'Red Rock Canyon Open Space', 'Old quarries and red ridges, without the crowds', 'Late afternoon', 'Dirt trails with real climbs. Ice in winter shade.', 'By car: free lots on Ridge Road', `
Red Rock Canyon Open Space | 38.8515,-104.8790 | Trailhead with restrooms
Quarry Pass | 38.8440,-104.8810 | Steps cut in the stone
Section 16 | 38.8330,-104.8850 | Pines and views over the city`, [0, 1, 2, 0]),
  ], ride: [
    R('garden-manitou', 'Garden of the Gods and Manitou Springs', 'Red rocks, then a spa town below Pikes Peak', 'Weekday mornings', 'Short steep hills. Cars look at the rocks, not at you.', 'By car: lots in Monument Valley Park', `
Monument Valley Park | 38.8420,-104.8285 | Gift of the city’s founder, from 1907
Garden of the Gods Visitor Center | 38.8785,-104.8700 | Water, maps and the best photo
Balanced Rock | 38.8650,-104.8985 | 700 tons on a small foot
Manitou Springs | 38.8590,-104.9170 | Eight free mineral springs
Old Colorado City | 38.8478,-104.8635 | Gold rush main street`),
    R('cheyenne-canon', 'The Broadmoor and Cheyenne Cañon', 'Granite walls, a waterfall and a grand hotel', 'Weekday mornings, May to October', '350 m climb, steep near the top. Falling rocks and slow cars.', 'By car: lots in Monument Valley Park', `
Monument Valley Park | 38.8420,-104.8285 | Gift of the city’s founder, from 1907
Bear Creek Regional Park | 38.8270,-104.8620 | Gardens and trails
Starsmore Visitor Center | 38.7905,-104.8655 | Water before the climb
Helen Hunt Falls | 38.7885,-104.9030 | Waterfall beside the road, turn back
The Broadmoor | 38.7910,-104.8490 | Pink hotel from 1918 on a lake`, [0, 1, 2, -3, 2, 4, 0]),
  ] },
  { id: 'salt-lake-city', name: 'Salt Lake City', st: 'UT', hub: 'Liberty Park', run: [
    R('city-creek', 'Memory Grove and City Creek Canyon', 'From the Capitol into a quiet canyon', 'Summer mornings: it stays cool', 'Steady climb. Works on the water plant close the canyon above mile 3 until about early 2027, and the road at times: check first.', 'Bus 200 to the Capitol, or TRAX to City Center', `
Utah State Capitol | 40.7774,-111.8882 | Granite dome over the valley
Memory Grove Park | 40.7760,-111.8850 | Memorials by the creek
City Creek Canyon | 40.7963,-111.8749 | Gate, water and restrooms
City Creek picnic sites | 40.8122,-111.8392 | Picnic sites under the firs, turn back`, 'ob'),
    R('liberty-ninth', 'Liberty Park and Ninth and Ninth', 'Around the big park, past a street of cafes', 'Any morning', 'Flat. A soft path rings the park.', 'TRAX to 900 South, 1 km away', `
Liberty Park | 40.7450,-111.8745 | Mill from 1852, pond and birds
9th and 9th | 40.7500,-111.8655 | Shops and a whale sculpture
Gilgal Sculpture Garden | 40.7595,-111.8695 | Sphinx with a familiar face, free
Trolley Square | 40.7580,-111.8720 | Old streetcar barns`, [0, 1, 2, 3, 0, [40.7475, -111.8715], [40.7430, -111.8715], [40.7425, -111.8765], 0]),
    R('sugar-house', 'Sugar House and Parleys', 'A park with the whole mountain front, and a hidden creek', 'Evenings, for the light on the peaks', 'Rolling. One tunnel under the highway.', 'S-Line streetcar to Fairmont', `
Sugar House Park | 40.7225,-111.8500 | Wide bowl with a pond
Hidden Hollow | 40.7265,-111.8560 | Creek behind the shops
Tanner Park | 40.7120,-111.8176 | View into Parleys Canyon`, [0, 1, 2, 0]),
  ], ride: [
    R('emigration-canyon', 'Emigration Canyon', 'The pioneers’ way in is now the riders’ way out', 'Mornings, April to October', 'Steady climb, gentle all the way. The course stays on the part with a bike lane.', 'TRAX to 900 South, 1 km away', `
Liberty Park | 40.7450,-111.8745 | Mill from 1852, pond and birds
This Is the Place Heritage Park | 40.7525,-111.8160 | Where Brigham Young saw the valley in 1847
Ruth’s Diner | 40.7617,-111.7806 | Old trolley car, open since 1930
Emigration Canyon Road | 40.7698,-111.7602 | Turn back where the bike lane ends`, 'ob'),
    R('jordan-river', 'Jordan River Parkway South', 'A river path with the Wasatch on one side', 'Spring and fall mornings', 'Flat. Some thorns: carry a spare tube.', 'TRAX to Historic Gardner, 1 km away', `
Gardner Village | 40.6090,-111.9225 | Old flour mill with shops
South Jordan Riverfront Park | 40.5536,-111.9107 | Ponds and restrooms
Bluffdale | 40.4850,-111.9280 | Narrows of the river
Jordan Narrows | 40.4453,-111.9270 | Turn back where the valleys meet`, 'ob'),
  ] },
  { id: 'boise', name: 'Boise', st: 'ID', hub: 'Julia Davis Park', run: [
    R('greenbelt-loop', 'Boise River Greenbelt Loop', 'Both banks, four parks and the blue field', 'Fall, for the yellow cottonwoods', 'Flat and paved. Some parts flood in May.', 'Buses to Main Street Station, 1 km away', `
Julia Davis Park | 43.6085,-116.2010 | Roses, museums and a pond
Kathryn Albertson Park | 43.6145,-116.2250 | Quiet ponds, no bikes
Ann Morrison Park | 43.6095,-116.2185 | Big lawns and a clock tower
Albertsons Stadium | 43.6029,-116.1959 | Home of the blue field
Municipal Park | 43.6035,-116.1843 | Tall trees by the river`, [0, 1, 2, 3, 4, 0]),
    R('hyde-park', 'Hyde Park and Camel’s Back', 'The Capitol, old streets and a sandy hill', 'Sunset from the top of the hill', 'Quiet streets. Steep sand on the hill, or use the side path.', 'Buses to Main Street Station', `
Idaho State Capitol | 43.6178,-116.1997 | Heated by hot springs
Hyde Park | 43.6315,-116.2020 | Small old main street
Camel’s Back Park | 43.6360,-116.2035 | View over the city
Fort Boise Park | 43.6149,-116.1921 | Site of the 1863 fort`),
    R('barber-park', 'East to Barber Park', 'Upstream, where the summer rafts begin', 'Mornings', 'Paved, with a wild dirt side for a change.', 'Buses to Main Street Station, 1 km away', `
Julia Davis Park | 43.6085,-116.2010 | Roses, museums and a pond
Municipal Park | 43.6035,-116.1843 | Tall trees by the river
Bown Crossing | 43.5744,-116.1547 | Food and coffee
Barber Park | 43.5675,-116.1391 | Raft put-in with water, turn back`, 'ob'),
  ], ride: [
    R('lucky-peak', 'Greenbelt to Lucky Peak', 'From downtown to the dam without a car', 'Mornings, before the canyon wind', 'Gentle climb and headwind on the way out. Goatheads: bring a spare tube.', 'Buses to Main Street Station, 1 km away', `
Julia Davis Park | 43.6085,-116.2010 | Roses, museums and a pond
Barber Park | 43.5675,-116.1391 | Raft put-in with water
Diversion Dam | 43.5380,-116.0940 | Power house from 1912
Sandy Point | 43.5290,-116.0590 | Beach below Lucky Peak Dam, turn back`, 'ob'),
    R('eagle', 'Greenbelt West to Eagle', 'Down the river to a small town', 'Weekend mornings', 'Paved, with a few gravel and street links on the north bank.', 'Buses to Main Street Station, 1 km away', `
Julia Davis Park | 43.6085,-116.2010 | Roses, museums and a pond
Esther Simplot Park | 43.6260,-116.2310 | Surf wave and swimming ponds
Garden City | 43.6500,-116.2750 | Wineries by the path
Eagle | 43.6954,-116.3540 | Coffee before you turn back`, 'ob'),
  ] },
  { id: 'sacramento', name: 'Sacramento', st: 'CA', hub: 'Old Sacramento', terrain: 'flat', run: [
    R('capitol-river', 'The Capitol and Old Sacramento', 'The gold bridge, wooden sidewalks and the dome', 'Early, before the heat', 'Planks in the old town are slick when wet.', 'Light rail to 8th & Capitol', `
California State Capitol | 38.5766,-121.4932 | Dome in a park of world trees
Tower Bridge | 38.5806,-121.5083 | Gold lift bridge from 1935
Old Sacramento | 38.5825,-121.5045 | Gold rush street and the railroad museum
California Governor’s Mansion | 38.5803,-121.4835 | Victorian house from 1877
Sutter’s Fort | 38.5723,-121.4711 | Where the city began`),
    R('land-park', 'William Land Park and the River', 'Ponds, a zoo and tall trees', 'Weekend mornings', 'Flat park roads with a soft edge.', 'Light rail to Broadway, 1 km away', `
William Land Park | 38.5410,-121.5000 | Ponds, lawns and an amphitheater
Sacramento Zoo | 38.5390,-121.5040 | Small zoo from 1927
Miller Regional Park | 38.5650,-121.5190 | Marina on the river
Broadway | 38.5630,-121.4940 | Tower Theatre neon`),
    R('american-river', 'American River from Sac State', 'A suspension bridge and shady levees', 'Mornings, all year', 'Dirt lane for runners beside the pavement.', 'Buses to Sacramento State', `
Guy West Bridge | 38.5624,-121.4202 | Small copy of the Golden Gate, from 1967
Campus Commons | 38.5700,-121.4130 | Levee over the river
Watt Avenue | 38.5665,-121.3830 | River access with water
William B. Pond Recreation Area | 38.5915,-121.3338 | Pond and deer, turn back`, 'ob'),
  ], ride: [
    R('american-river-trail', 'American River Bike Trail', 'Oak woods and deer, straight from the old town', 'Spring, for the wildflowers', 'Speed limit of 15 mph. Some tents near downtown: ride by day.', 'Amtrak and light rail to Sacramento Valley Station', `
Old Sacramento | 38.5825,-121.5045 | Gold rush street and the railroad museum
Discovery Park | 38.6005,-121.5060 | Where the two rivers meet
Guy West Bridge | 38.5624,-121.4202 | Small copy of the Golden Gate, from 1967
William B. Pond Recreation Area | 38.5915,-121.3338 | Pond, deer and water, turn back`, 'ob'),
    R('folsom', 'Lake Natoma to Folsom', 'Bluffs, a calm lake and an old gold town', 'Weekday mornings', 'Rolling, with tight curves on the north shore. Rattlesnakes in summer.', 'Light rail to Hazel', `
Nimbus Fish Hatchery | 38.6335,-121.2250 | Salmon climb the ladder in fall
Black Miners Bar | 38.6780,-121.1830 | Beach across from the town
Beals Point | 38.7207,-121.1727 | Folsom Lake, with water and restrooms
Historic Folsom | 38.6763,-121.1807 | Wooden sidewalks and coffee
Willow Creek | 38.6480,-121.1880 | Quiet south shore`),
  ] },
];
