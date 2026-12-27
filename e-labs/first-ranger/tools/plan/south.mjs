// Cities of the South, added 2026-12-26: runs and rides of each city together.
import { R } from './kit.mjs';
export const CITIES = [
  { id: 'houston', name: 'Houston', st: 'TX', hub: 'Buffalo Bayou Park', terrain: 'flat', run: [
    R('buffalo-bayou', 'Buffalo Bayou Loop', 'Both banks of the bayou, with downtown ahead on the way back', 'Before 8 am from May to September', 'The low path floods after heavy rain: use the upper one.', 'Parking at the Water Works, or METRORail to Theater District', `
The Water Works | 29.7627,-95.3770 | Lawn and skyline over a 1926 reservoir
Eleanor Tinsley Park | 29.7612,-95.3782 | Best photo of downtown
Waugh Drive Bat Colony | 29.7622,-95.3975 | Bats fly out at sunset
Buffalo Bayou at Shepherd | 29.7600,-95.4080 | West end, cross to the other bank
Rosemont Bridge | 29.7626,-95.3914 | Footbridge over the bayou`),
    R('hermann-rice', 'Hermann Park and Rice', 'Gardens, a lake and the oaks around Rice University', 'Early, all year: it is shaded', 'The Rice loop is soft crushed gravel under the trees.', 'METRORail to Hermann Park/Rice U', `
McGovern Centennial Gardens | 29.7225,-95.3868 | Garden mount with a spiral path
Miller Outdoor Theatre | 29.7195,-95.3885 | Free shows from spring to fall
McGovern Lake | 29.7165,-95.3900 | Lake, train and ducks
Lovett Hall | 29.7185,-95.3985 | The first building of Rice, from 1912
Rice Stadium | 29.7163,-95.4093 | Kennedy announced the Moon program here`),
    R('memorial-park', 'Memorial Park', 'The most popular running trail in Texas, and the new prairie', 'Sunrise or after 7 pm', 'Crushed granite, with lights and water. Parking is paid.', 'Bus 20, or parking by the Running Trails Center', `
Seymour Lieberman Trail | 29.7650,-95.4410 | The 4.8 km loop everyone runs
Eastern Glades | 29.7665,-95.4300 | Lake and boardwalks
Memorial Park Land Bridge | 29.7640,-95.4475 | Prairie hills over the parkway, from 2023`, [0, [29.76873, -95.44497], [29.77697, -95.43562], [29.7720, -95.4312], 1, 0, 2, 0]),
    R('heights', 'The Heights and White Oak Bayou', 'Old houses, coffee and the bayou trail', 'Weekend mornings', 'Shade on the boulevard, none along the bayou.', 'Bus 40, or street parking on Heights Boulevard', `
Donovan Park | 29.7838,-95.3969 | Wooden playground in the middle of the Heights
Heights Boulevard | 29.7908,-95.3976 | Walk under the trees with sculptures
Stude Park | 29.7785,-95.3850 | Hill over the bayou
White Oak Bayou | 29.7860,-95.4130 | Paved trail with herons`),
  ] },
  { id: 'dallas', name: 'Dallas', st: 'TX', hub: 'Klyde Warren Park', run: [
    R('white-rock-lake', 'White Rock Lake', 'The full lap of the city’s favorite lake', 'Sunrise, from the east shore', 'Little shade. Cyclists share the path: keep right.', 'By car: free lots at the Bath House', `
Bath House Cultural Center | 32.8408,-96.7154 | Art Deco bathhouse from 1930
Mockingbird Point | 32.8486,-96.7250 | Footbridge at the north end
White Rock Lake Spillway | 32.8139,-96.7258 | Water over the old dam
Dallas Arboretum and Botanical Garden | 32.8230,-96.7180 | Gardens behind the fence, on the shore`, [0, 1, 2, [32.81867, -96.71926], [32.82902, -96.71666], 0]),
    R('katy-trail', 'Katy Trail', 'The shaded railroad trail from uptown to SMU', 'Weekday mornings. Busy after work', 'Two lanes: a soft one for runners beside the concrete.', 'DART to Victory or Pearl/Arts District', `
Klyde Warren Park | 32.7894,-96.8017 | Park built over a freeway in 2012
American Airlines Center | 32.7905,-96.8103 | South end of the trail
Reverchon Park | 32.8010,-96.8125 | Stone steps from the 1930s
Knox Street | 32.8215,-96.7895 | Coffee and shops by the trail
Southern Methodist University | 32.8385,-96.7845 | Turn back near the campus`, 'ob'),
    R('downtown-trinity', 'Dealey Plaza and the Trinity Bridges', 'Downtown landmarks and the skyline from the bridge', 'Sunset, when the towers light up', 'Hot and without shade on the bridge.', 'DART to Pearl/Arts District', `
Klyde Warren Park | 32.7894,-96.8017 | Park built over a freeway in 2012
Dealey Plaza | 32.7788,-96.8083 | Where President Kennedy was shot in 1963
Ronald Kirk Bridge | 32.7805,-96.8230 | Old viaduct, now only for people
Dallas City Hall | 32.7765,-96.7970 | Leaning concrete by I. M. Pei
Dallas Farmers Market | 32.7775,-96.7895 | Food hall, open every day`),
  ], ride: [
    R('white-rock-creek', 'White Rock Lake and Creek', 'A lap of the lake, then the creek trail north', 'Weekday mornings', 'The creek trail floods and gets muddy after storms.', 'By car: free lots at the Bath House', `
Bath House Cultural Center | 32.8408,-96.7154 | Art Deco bathhouse from 1930
White Rock Lake Spillway | 32.8139,-96.7258 | Water over the old dam
Mockingbird Point | 32.8486,-96.7250 | Start of the creek trail
Harry S. Moss Park | 32.8925,-96.7560 | Woods and soccer fields
Anderson Bonner Park | 32.9167,-96.7763 | Turn back by the footbridge`, [0, 1, 3, -4, 3, 2, 0]),
    R('three-trails', 'Katy, SoPac and Santa Fe Trails', 'Uptown, the lake and Deep Ellum on three trails', 'Sunday mornings', 'Short street links between the trails and downtown.', 'DART to Pearl/Arts District', `
Klyde Warren Park | 32.7894,-96.8017 | Park built over a freeway in 2012
Reverchon Park | 32.8010,-96.8125 | On the Katy Trail
Mockingbird Station | 32.8380,-96.7750 | Link to the next trail
White Rock Lake | 32.8330,-96.7270 | West shore of the lake
White Rock Lake Spillway | 32.8139,-96.7258 | Start of the Santa Fe Trail
Deep Ellum | 32.7843,-96.7810 | Music clubs and murals`),
  ] },
  { id: 'san-antonio', name: 'San Antonio', st: 'TX', hub: 'The Alamo', run: [
    R('mission-reach', 'Mission Reach', 'Along the restored river to two Spanish missions', 'Morning, October to April', 'Wide concrete path with little shade.', 'Buses to South Alamo St', `
Blue Star Arts Complex | 29.4095,-98.4955 | Galleries and a brewery by the river
Roosevelt Park | 29.4008,-98.4877 | Lone Star brewery ruins next door
Mission Concepción | 29.3907,-98.4915 | Church from 1755, almost as built
Mission San José | 29.3622,-98.4797 | The largest one, turn back here`, 'ob'),
    R('museum-reach', 'River Walk to the Pearl and Brackenridge', 'The quiet end of the River Walk', 'Before 9 am, while the River Walk is empty', 'Stairs at a few bridges. The path is narrow downtown.', 'Buses to Alamo Plaza', `
The Alamo | 29.4260,-98.4861 | The old mission and its battle of 1836
San Antonio Museum of Art | 29.4375,-98.4822 | Art in a former brewery
Pearl | 29.4426,-98.4796 | Brewery turned into food and shops
Brackenridge Park | 29.4554,-98.4748 | Oaks where the river begins
Japanese Tea Garden | 29.4613,-98.4775 | Ponds in an old quarry, free`, 'ob'),
    R('king-william', 'King William and the Tower', 'Old houses, the river and the sky tower', 'Late afternoon', 'Short and flat. Uneven sidewalks in King William.', 'Buses to Alamo Plaza', `
The Alamo | 29.4260,-98.4861 | The old mission and its battle of 1836
Tower of the Americas | 29.4190,-98.4836 | 229 m tower from the 1968 fair
King William | 29.4142,-98.4916 | German merchants’ houses from the 1800s
Blue Star Arts Complex | 29.4095,-98.4955 | Galleries and a brewery by the river
San Fernando Cathedral | 29.4244,-98.4938 | One of the oldest cathedrals in the country`),
  ], ride: [
    R('missions', 'The Missions Trail', 'All the Spanish missions, on the river path', 'Morning, October to April', 'Low crossings flood after rain. Carry water in summer.', 'Buses to South Alamo St', `
Blue Star Arts Complex | 29.4095,-98.4955 | Galleries and a brewery by the river
Mission Concepción | 29.3907,-98.4915 | Church from 1755, almost as built
Mission San José | 29.3622,-98.4797 | The largest, with the rose window
Mission San Juan Capistrano | 29.3322,-98.4555 | White chapel among the fields
Mission Espada | 29.3178,-98.4500 | Last mission, turn back`, 'ob'),
    R('salado-creek', 'Salado Creek Greenway', 'Oaks and limestone on the north side', 'Weekday mornings', 'Closed after floods. A few steep ramps.', 'By car: lots at Phil Hardberger Park', `
Phil Hardberger Park East | 29.5591,-98.5153 | Land bridge for deer and people
Walker Ranch Senior Center | 29.5549,-98.5035 | Trailhead by the old ranch
McAllister Park | 29.5467,-98.4469 | Woods full of deer, with water
Lady Bird Johnson Park | 29.5344,-98.4253 | Turn back by the creek`, [0, 1, [29.5542, -98.4830], [29.5509, -98.4755], [29.5441, -98.4657], [29.5451, -98.4550], 2, -3, 2, [29.5451, -98.4550], [29.5441, -98.4657], [29.5509, -98.4755], [29.5542, -98.4830], 1, 0]),
  ] },
  { id: 'nashville', name: 'Nashville', st: 'TN', hub: 'John Seigenthaler Pedestrian Bridge', run: [
    R('capitol-germantown', 'Broadway, the Capitol and Germantown', 'The bridge, the hill and the old brick streets', 'Before 9 am, before Broadway wakes up', 'One short hill to the Capitol. Broken glass near Broadway on weekend mornings.', 'Buses to WeGo Central, 1 km away', `
John Seigenthaler Pedestrian Bridge | 36.1618,-86.7720 | The classic skyline photo
Ryman Auditorium | 36.1612,-86.7785 | Home of country music since the 1940s
Tennessee State Capitol | 36.1659,-86.7844 | On the highest hill downtown
Bicentennial Capitol Mall State Park | 36.1715,-86.7885 | A map of the state in granite, with fountains
Germantown | 36.1780,-86.7900 | Brick houses and bakeries
Fort Nashborough | 36.1645,-86.7755 | Log fort by the river`),
    R('centennial-belmont', 'The Parthenon, Vanderbilt and 12 South', 'Parks, two campuses and a street of cafes', 'Weekday mornings', 'Rolling sidewalks. Narrow ones on Belmont Boulevard.', 'Buses 3 and 7 to Centennial Park', `
Parthenon | 36.1497,-86.8133 | Full-size copy of the Greek temple
Vanderbilt University | 36.1447,-86.8027 | Campus that is also an arboretum
Belmont Mansion | 36.1335,-86.7945 | Villa from 1853 on the campus
Sevier Park | 36.1190,-86.7895 | Lawn at the end of 12 South, turn back`, 'ob'),
    R('shelby-bottoms', 'Shelby Bottoms Greenway', 'Flat river woods ten minutes from downtown', 'Fall and spring mornings', 'Paved and quiet. The river floods the low end now and then.', 'By car: lots at Shelby Park', `
Shelby Park | 36.1690,-86.7290 | Lake and ball fields
Shelby Bottoms Nature Center | 36.1655,-86.7235 | Water, restrooms and maps
Shelby Bottoms | 36.1800,-86.7000 | Meadows full of birds
Cumberland River Pedestrian Bridge | 36.1901,-86.6906 | High bridge over the river, turn back`, 'ob'),
  ], ride: [
    R('stones-river', 'Two Rivers to Percy Priest Dam', 'River greenways all the way to the lake', 'Weekday mornings', 'A few steep ramps. Little water after Two Rivers.', 'By car: lots at Shelby Park', `
Shelby Park | 36.1690,-86.7290 | Lake and ball fields
Cumberland River Pedestrian Bridge | 36.1901,-86.6906 | High bridge over the river
Two Rivers Park | 36.1915,-86.6780 | Old mansion and a skate park
Heartland Park | 36.1902,-86.6636 | Bend of the Stones River
Percy Priest Dam | 36.1587,-86.6210 | Climb to the lake view, turn back`, [0, 2, 3, [36.1940, -86.6525], [36.1880, -86.6443], [36.1706, -86.6380], [36.1646, -86.6296], -4, [36.1646, -86.6296], [36.1706, -86.6380], [36.1880, -86.6443], [36.1940, -86.6525], 3, 2, 0]),
    R('warner-parks', 'The Hills of Warner Parks', 'Forest roads and stone gates, all up and down', 'Weekday mornings', 'Short climbs over 10 percent. Park roads have slow cars and some rough pavement.', 'By car: lots on Belle Meade Boulevard', `
Percy Warner Park | 36.0905,-86.8735 | Stone steps at the end of the boulevard
Warner Parks forest roads | 36.0726,-86.8791 | Winding road under the trees
Steeplechase | 36.0568,-86.8935 | Horse racing course on the far side`, [0, [36.0761, -86.8730], 1, [36.0648, -86.8793], 2, 0]),
  ] },
  { id: 'memphis', name: 'Memphis', st: 'TN', hub: 'Beale Street Landing', terrain: 'flat', run: [
    R('big-river-crossing', 'Big River Crossing', 'Run across the Mississippi on an old railroad bridge', 'Sunset, before the bridge lights come on', 'Trains pass right beside you. The way back into the wind is slow.', 'Trolley or walk from Beale Street', `
Beale Street Landing | 35.1400,-90.0565 | Riverboats leave from here
Tom Lee Park | 35.1368,-90.0629 | Riverfront park, made new in 2023
Martyrs Park | 35.1265,-90.0720 | On the bluff by the bridges
Big River Crossing | 35.1285,-90.0765 | Longest public walkway over the Mississippi, from 2016
West Memphis side | 35.1290,-90.0900 | Fields in Arkansas, turn back`, [0, 1, -4, 1, 0]),
    R('mud-island', 'Mud Island and the Pyramid', 'The river park between two bridges', 'Summer evenings', 'No shade on the river side.', 'Trolley or walk from Beale Street', `
Beale Street Landing | 35.1400,-90.0565 | Riverboats leave from here
Memphis Pyramid | 35.1555,-90.0519 | Former arena from 1991, 98 m high
Mississippi River Greenbelt Park | 35.1620,-90.0560 | Grass and barges
Harbor Town | 35.1714,-90.0514 | Front porches and a small square`, [0, 1, 2, 3, 1, 0]),
    R('overton-park', 'Overton Park and Midtown', 'Old forest, the zoo and porches in Midtown', 'Mornings, all year', 'Forest paths are soft; the main road there is closed to cars.', 'Bus 50 on Poplar Avenue', `
Overton Park Shell | 35.1455,-89.9945 | Elvis played his first paid concert here in 1954
Old Forest | 35.1480,-89.9850 | Uncut woods in the middle of the city
Memphis Zoo | 35.1505,-89.9935 | Egyptian gate on the park side
Crosstown Concourse | 35.1520,-90.0130 | Giant Sears warehouse, now a small town`, [0, 1, 2, 3, 0]),
  ], ride: [
    R('greenline', 'Shelby Farms Greenline', 'A rail trail to one of the largest city parks', 'Weekend mornings', 'Watch the crossings: cars do not always stop.', 'Bus 50 on Poplar Avenue', `
Overton Park Shell | 35.1455,-89.9945 | Elvis played his first paid concert here in 1954
Broad Avenue Arts District | 35.1475,-89.9740 | Murals, coffee and a water tower
Shelby Farms Greenline | 35.1440,-89.9200 | Railroad line, now car-free
Hyde Lake | 35.1370,-89.8330 | Boats, bison nearby and water, turn back`, 'ob'),
    R('wolf-river', 'Wolf River Greenway', 'Shaded river path from Shelby Farms to Germantown', 'Spring and fall', 'Low parts are under water after big storms.', 'By car: free lots at Shelby Farms', `
Shelby Farms Park Visitor Center | 35.1386,-89.8330 | Water, restrooms and bike rental
Wolf River Nature Area | 35.1090,-89.8080 | Boardwalk in the woods
Cameron Brown Park | 35.1007,-89.7723 | Turn back in Germantown`, [0, [35.1236, -89.8486], 1, -2, 1, [35.1236, -89.8486], 0]),
  ] },
  { id: 'new-orleans', name: 'New Orleans', st: 'LA', hub: 'Jackson Square', terrain: 'flat', run: [
    R('french-quarter', 'French Quarter, Crescent Park and Treme', 'The oldest streets in the city, before they fill up', 'Sunrise, when the streets are washed', 'Broken sidewalks: watch your feet. Stairs or a lift up to Crescent Park.', 'Streetcar to Canal Street', `
Jackson Square | 29.9574,-90.0629 | Cathedral, artists and beignets
French Market | 29.9610,-90.0585 | Stalls since 1791
Crescent Park | 29.9612,-90.0440 | Rusty arch bridge over the tracks
Louis Armstrong Park | 29.9616,-90.0670 | Congo Square, where jazz has its roots
Bourbon Street | 29.9585,-90.0655 | Quiet only at this hour`, [0, 1, [29.96141, -90.05456], [29.96026, -90.03799, 1], [29.96141, -90.05456], -3, 4, 0]),
    R('audubon', 'Audubon Park and St. Charles Avenue', 'Live oaks, the river and the streetcar line', 'Morning, all year', 'The grass between the tracks is a local running lane: face the streetcars.', 'St. Charles streetcar to Audubon Park', `
Audubon Park | 29.9340,-90.1230 | Lagoon loop under the oaks
The Fly | 29.9200,-90.1338 | Lawn on the levee, ships go by
Tulane University | 29.9375,-90.1210 | Across the avenue from the park
Touro Synagogue | 29.9270,-90.0985 | Dome from 1909 on the avenue, turn back`, [0, 1, 0, 2, -3, 2, 0]),
    R('city-park', 'City Park and Bayou St. John', 'Moss, lagoons and the old bayou', 'Winter and spring mornings', 'Flat paths and park roads. Mosquitoes in summer.', 'Canal streetcar to City Park', `
New Orleans Museum of Art | 29.9865,-90.0935 | Columns and a sculpture garden, free
Big Lake | 29.9880,-90.0885 | Loop path with pelicans
Popp Fountain | 29.9956,-90.0986 | Columns around a 1937 fountain
Magnolia Bridge | 29.9810,-90.0887 | Iron footbridge over the bayou
Pitot House | 29.9819,-90.0891 | Creole house from around 1800`),
  ], ride: [
    R('lakefront', 'Lafitte Greenway to the Lake', 'From the Quarter to the seawall on Lake Pontchartrain', 'Sunday mornings, when Lakeshore Drive is calm', 'Open and windy by the lake. Cross the big avenues at the lights.', 'Streetcar to Canal Street', `
Louis Armstrong Park | 29.9625,-90.0675 | Congo Square, where jazz has its roots
Lafitte Greenway | 29.9705,-90.0850 | Rail line turned into a park in 2015
City Park | 29.9930,-90.0935 | Moss on oaks hundreds of years old
Lakeshore Drive | 30.0270,-90.0800 | Stepped seawall from the 1930s
New Canal Lighthouse | 30.0270,-90.1120 | Rebuilt after Katrina, small museum`, [0, 1, 2, 3, 4, 2, 1, 0]),
    R('levee', 'Mississippi Levee to Kenner', 'High on the levee, with ships on one side', 'Early, before the wind', 'No shade and no water for long stretches.', 'St. Charles streetcar to Audubon Park', `
Audubon Park | 29.9340,-90.1230 | Oaks and a lagoon
Huey P. Long Bridge | 29.9516,-90.1691 | Rail and road bridge from 1935
River Ridge | 29.9583,-90.2246 | Batture woods below the levee
Rivertown | 29.9736,-90.2518 | Old Kenner, turn back`, [0, [29.9340, -90.1339], [29.9531, -90.1377], [29.9597, -90.1548], 1, 2, -3, 2, 1, [29.9597, -90.1548], [29.9531, -90.1377], [29.9340, -90.1339], 0]),
  ] },
  { id: 'orlando', name: 'Orlando', st: 'FL', hub: 'Lake Eola Park', terrain: 'flat', run: [
    R('lake-eola', 'Lake Eola to Loch Haven', 'Swans, brick streets and three lakes', 'Before 8 am, all year', 'Brick streets are uneven. Hot after 9 am from May to October.', 'SunRail to Church Street, LYNX buses', `
Lake Eola Park | 28.5437,-81.3735 | Swan boats and a fountain
Lake Ivanhoe | 28.5600,-81.3770 | Lake below the highway, with antiques nearby
Loch Haven Park | 28.5725,-81.3645 | Art and science museums
Harry P. Leu Gardens | 28.5685,-81.3560 | Camellias and roses
Lake Eola Heights | 28.5500,-81.3725 | Old houses and oaks`),
    R('winter-park', 'Winter Park Lakes', 'Brick streets, oaks and lakefront gardens', 'Weekend mornings, with the farmers market on Saturday', 'Narrow brick streets with little traffic.', 'SunRail or Amtrak to Winter Park', `
Central Park | 28.5985,-81.3510 | Lawn on Park Avenue, by the station
Rollins College | 28.5925,-81.3485 | Spanish style campus on Lake Virginia
Kraft Azalea Garden | 28.6107,-81.3452 | Cypress trees and herons on Lake Maitland
Casa Feliz | 28.6035,-81.3497 | Brick farmhouse from 1932, moved whole`),
    R('lake-baldwin', 'Lake Baldwin and Cady Way', 'A lake loop and a car-free trail', 'Mornings', 'Flat and paved. Alligators live in the lake: stay off the edge.', 'By car: lots at Blue Jacket Park', `
Blue Jacket Park | 28.5752,-81.3378 | Fields of a former navy base
Lake Baldwin | 28.5705,-81.3272 | Loop with docks and cafes
Fleet Peeples Park | 28.5790,-81.3260 | Dog beach on the north shore
Cady Way Trail | 28.5700,-81.3170 | Shaded trail with a bridge`),
  ], ride: [
    R('west-orange', 'West Orange Trail', 'The trail that brought a town back to life', 'Weekday mornings', 'Spring fed parks nearby for a swim. Busy in Winter Garden on Saturdays.', 'By car: free lots at Killarney Station', `
Killarney Station | 28.5480,-81.6550 | Bike rental, water and restrooms
Oakland Nature Preserve | 28.5563,-81.6405 | Boardwalk to Lake Apopka
Winter Garden | 28.5653,-81.5862 | Brick main street right on the trail
Chapin Station | 28.5832,-81.5650 | Orchid garden and water
Clarcona Horse Park | 28.6274,-81.5031 | Horses and oaks, turn back`, 'ob'),
    R('cross-seminole', 'Cady Way to Oviedo', 'Two trails linked by a bridge, to a small town', 'Winter and spring', 'Many side streets in the first part. Little shade near the college.', 'By car: lots at Cady Way Park', `
Cady Way Park | 28.5865,-81.3290 | Pool, water and trailhead
Cady Way Trail | 28.5935,-81.3166 | Shaded trail with a bridge
Cross Seminole Trail | 28.6208,-81.2652 | Across the county line
Oviedo | 28.6677,-81.2095 | Town known for its loose chickens, turn back`, [0, [28.6065, -81.2910], 2, [28.6335, -81.2384], -3, [28.6335, -81.2384], 2, [28.6065, -81.2910], 0]),
  ] },
  { id: 'tampa', name: 'Tampa', st: 'FL', hub: 'Curtis Hixon Waterfront Park', terrain: 'flat', run: [
    R('bayshore', 'Bayshore Boulevard', 'One of the longest sidewalks in the world, on the bay', 'Sunrise', 'No shade. Waves come over the wall in storms.', 'Streetcar and buses to downtown', `
Curtis Hixon Waterfront Park | 27.9487,-82.4615 | Lawn across from the minarets
Platt Street Bridge | 27.9420,-82.4590 | Start of the balustrade
Bayshore Boulevard | 27.9246,-82.4836 | Mansions on one side, dolphins on the other
Ballast Point Park | 27.8895,-82.4815 | Pier with food and water, turn back`, 'ob'),
    R('riverwalk', 'Tampa Riverwalk and the University', 'Both banks of the Hillsborough River', 'Evenings, with the bridges lit', 'Crowded on weekends north of downtown.', 'Streetcar and buses to downtown', `
Curtis Hixon Waterfront Park | 27.9487,-82.4615 | Lawn across from the minarets
Sparkman Wharf | 27.9420,-82.4475 | Containers with food and beer
Henry B. Plant Museum | 27.9455,-82.4640 | Grand hotel from 1891 with silver minarets
Julian B. Lane Riverfront Park | 27.9535,-82.4660 | Lawns on the west bank
Armature Works | 27.9615,-82.4640 | Food hall in the old streetcar barn`),
    R('davis-islands', 'Davis Islands', 'Islands made in the 1920s, with ships close by', 'Late afternoon, for the sunset at the south end', 'Quiet streets. Small planes land next to the path.', 'By car: lots at Marjorie Park', `
Marjorie Park | 27.9335,-82.4540 | Marina across from the port
Seaplane Basin Park | 27.9135,-82.4560 | Beach and boat ramp
Davis Islands Beach | 27.9126,-82.4463 | South end, with dogs and sailboats
Davis Islands Village | 27.9270,-82.4570 | Small square with cafes`, [0, 1, -2, 3, 0]),
  ], ride: [
    R('courtney-campbell', 'Courtney Campbell Causeway', 'A path of its own across Tampa Bay', 'Early, before the wind', 'Full sun and wind. One high bridge. The course turns back before the Clearwater side, where works have closed the trail at times.', 'By car: free lots at Cypress Point Park', `
Cypress Point Park | 27.9530,-82.5465 | Beach and dunes near the airport
Ben T. Davis Beach | 27.9682,-82.5732 | Sand, water and restrooms
Courtney Campbell Trail | 27.9704,-82.6190 | High bridge with a long view of the bay
Causeway beaches | 27.9687,-82.6336 | Mangroves and shore on the far side, turn back`, 'ob'),
    R('pinellas', 'St. Petersburg and the Pinellas Trail', 'From the pier to the gulf side on a rail trail', 'Weekend mornings', 'Bridges over the big roads. Some rough blocks west of downtown.', 'By car: garages downtown in St. Petersburg', `
St. Pete Pier | 27.7735,-82.6245 | New pier from 2020, with a beach
Tropicana Field | 27.7682,-82.6534 | Dome beside the trail
Pinellas Trail | 27.7646,-82.7181 | Old railroad to the north
Long Bayou Bridge | 27.8291,-82.7829 | Pelicans over the water, turn back`, [0, 1, [27.7627, -82.6999], [27.7777, -82.7367], [27.8053, -82.7465], -3, [27.8053, -82.7465], [27.7777, -82.7367], [27.7627, -82.6999], 1, 0]),
  ] },
  { id: 'charlotte', name: 'Charlotte', st: 'NC', hub: 'Romare Bearden Park', run: [
    R('rail-trail', 'The Rail Trail to South End', 'Beside the light rail, past murals and breweries', 'Weekday mornings', 'The path stops at some streets: follow the signs.', 'LYNX Blue Line to 3rd St', `
Romare Bearden Park | 35.2270,-80.8480 | Falls and the skyline
Bank of America Stadium | 35.2258,-80.8528 | Home of the Panthers
Atherton Mill | 35.2085,-80.8605 | Cotton mill with shops
New Bern | 35.1995,-80.8690 | Turn back at the station`, 'ob'),
    R('little-sugar-creek', 'Freedom Park and Little Sugar Creek', 'The lake park and the creek to uptown', 'Any morning', 'Floods at the low crossings after storms.', 'By car: lots on East Boulevard', `
Freedom Park | 35.1935,-80.8430 | Lake, water and restrooms
Metropolitan | 35.2120,-80.8345 | Shops where the creek runs open again
Elizabeth Park | 35.2178,-80.8331 | Small park by the college
First Ward Park | 35.2285,-80.8375 | Lawn uptown, turn back`, 'ob'),
    R('mcalpine-creek', 'McAlpine Creek Greenway', 'Soft gravel, a lake and the state’s cross-country course', 'Cool mornings, and fall for the races', 'Fine gravel, flat and wide. Muddy after rain.', 'By car: free lots on Monroe Road', `
McAlpine Creek Park | 35.1507,-80.7404 | Start of the races
McAlpine Lake | 35.1540,-80.7480 | Loop around the water
Campbell Creek | 35.1620,-80.7420 | North arm under the trees
James Boyce Park | 35.1444,-80.7656 | Quiet end, turn back`, [0, 1, 2, 0, -3, 0]),
    R('four-mile-creek', 'Four Mile and McMullen Creeks', 'Boardwalks and woods in the south of the city', 'Spring mornings', 'Wooden boards are slick when wet. Shared with families.', 'By car: lots on Johnston Road', `
McMullen Creek Greenway | 35.0763,-80.8617 | Trailhead on Johnston Road
McAlpine Creek Greenway | 35.0701,-80.8538 | Wide path in the flood plain
Four Mile Creek Greenway | 35.0783,-80.8202 | Boardwalks near Rea Road, turn back`, 'ob'),
  ], ride: [
    R('cross-charlotte', 'Cross Charlotte Trail South', 'Creek greenways from Freedom Park to the south', 'Weekday mornings', 'Short street links at the gaps. Closed after floods.', 'By car: lots on East Boulevard', `
Freedom Park | 35.1916,-80.8424 | Lake, water and restrooms
Huntingtowne Farms Park | 35.1317,-80.8649 | Woods along the creek
Little Sugar Creek Greenway | 35.1090,-80.8780 | Boardwalks and wetlands, turn back`, 'ob'),
  ] },
  { id: 'raleigh', name: 'Raleigh', st: 'NC', hub: 'North Carolina State Capitol', run: [
    R('dix-park', 'Dix Park and Pullen Park', 'The skyline from the hill, then an old carousel', 'Sunrise or sunset at the big field', 'Rolling. New play areas opened in 2025: busy on weekends.', 'GoRaleigh buses to Moore Square', `
North Carolina State Capitol | 35.7804,-78.6391 | Greek Revival granite from 1840
Dorothea Dix Park | 35.7680,-78.6580 | Fields with the best skyline view
Pullen Park | 35.7797,-78.6625 | Carousel from 1900 and a small train
NC State Memorial Belltower | 35.7861,-78.6635 | Bells of the university`),
    R('lake-johnson', 'Lake Johnson', 'Two shaded lake loops with a long boardwalk', 'Fall, for the color', 'The east loop is paved and hilly; the west one is dirt.', 'By car: lots on Avent Ferry Road', `
Lake Johnson Park | 35.7625,-78.7179 | Boathouse, water and restrooms
Lake Johnson dam | 35.7625,-78.7049 | Low water and herons
Lake Johnson west loop | 35.7620,-78.7250 | Dirt trail in the pines`, [0, [35.7650, -78.7078], 1, [35.7599, -78.7083], [35.7557, -78.7148], [35.7583, -78.7162], [35.7611, -78.7166], 2, [35.7669, -78.7230], [35.7692, -78.7211], 0]),
    R('shelley-lake', 'Shelley Lake and Mine Creek', 'A flat lake and a wooded greenway', 'Mornings', 'All paved, with short hills at the bridges.', 'By car: lots on West Millbrook Road', `
Shelley Lake Park | 35.8623,-78.6593 | Loop with art center and restrooms
Mine Creek Greenway | 35.8720,-78.6560 | North along the creek
Ironwood Trail | 35.8450,-78.6680 | South to North Hills
North Hills | 35.8380,-78.6440 | Coffee and shops`, [0, -1, 0, 2, 3, 2, 0]),
  ], ride: [
    R('neuse-river', 'Neuse River Trail', 'A smooth path through the woods below the dam', 'October, for the fall color', 'Quiet, with nowhere to buy anything. Repairs and sewer works close parts further south: see the greenway alerts of the city before you go on.', 'By car: lots below Falls Lake Dam', `
Falls Lake Dam | 35.9405,-78.5805 | Start of the trail, with kayaks
Neuse River Trail, north | 35.9177,-78.5609 | Boardwalks and tall trees
Neuse River Trail, south | 35.8913,-78.5342 | Turn back before the closed part`, 'ob'),
    R('american-tobacco', 'American Tobacco Trail, Durham', 'A rail trail from the ballpark to the woods', 'Weekday mornings', 'Paved in Durham. Go in a group near downtown after dark.', 'GoTriangle bus or Amtrak to Durham', `
Durham Bulls Athletic Park | 35.9918,-78.9044 | Ballpark with the snorting bull
American Tobacco Trail | 35.9370,-78.9075 | Pines on both sides
Southpoint | 35.9063,-78.9451 | Bridge over the highway
Massey Chapel Road | 35.8946,-78.9535 | Quiet end of the course, turn back`, [0, 1, 2, -3, 2, 1, 0]),
  ] },
  { id: 'richmond', name: 'Richmond', st: 'VA', hub: 'Brown’s Island', run: [
    R('james-river', 'Belle Isle and the River Bridges', 'Three bridges over the rapids, downtown', 'Mornings, when the herons fish', 'Rocky paths on Belle Isle, stairs at one bridge. Brown’s Island is being rebuilt until early 2027: the Canal Walk goes around it.', 'GRTC Pulse to Main Street or 5th St', `
Historic Tredegar | 37.5355,-77.4455 | Old ironworks by the river, now a museum
T. Tyler Potterfield Memorial Bridge | 37.5330,-77.4470 | Walkway on an old dam, from 2016
Belle Isle | 37.5290,-77.4530 | Civil War prison camp, now woods and rocks
Manchester Climbing Wall | 37.5296,-77.4459 | Old bridge piers with climbers
Canal Walk | 37.5335,-77.4330 | Along the canal from 1790`, [0, 1, 3, 2, 0, 4, 0]),
    R('monument-carytown', 'The Fan, Carytown and Maymont', 'Row houses, a museum and a Gilded Age estate', 'Weekend mornings', 'Brick sidewalks lift in places.', 'GRTC Pulse to Science Museum', `
Virginia Museum of Fine Arts | 37.5563,-77.4740 | Free, open every day
Carytown | 37.5536,-77.4820 | Color, shops and a 1928 movie palace
Virginia War Memorial Carillon | 37.5410,-77.4860 | Bell tower in Byrd Park
Maymont | 37.5365,-77.4775 | Gardens and a mansion over the river
Monroe Park | 37.5465,-77.4510 | Heart of the university district`),
    R('church-hill', 'Church Hill Overlooks', 'The hill where the city began, and its views', 'Sunset at Libby Hill', 'Steep streets with old cobbles.', 'GRTC Pulse to Main Street Station', `
Virginia State Capitol | 37.5388,-77.4336 | Designed by Jefferson
St. John’s Church | 37.5315,-77.4195 | “Give me liberty, or give me death”
Chimborazo Park | 37.5255,-77.4110 | Hospital hill in the Civil War
Libby Hill Park | 37.5270,-77.4165 | The river bend that named the city`),
  ], ride: [
    R('capital-trail', 'Virginia Capital Trail', 'Paved path through fields where the country began', 'Spring and fall', 'Smooth and easy. Food only at the start.', 'GRTC Pulse to Orleans Street', `
Great Shiplock Park | 37.5265,-77.4215 | Old canal lock, start of the trail
Rocketts Landing | 37.5170,-77.4166 | Restaurants by the river
Dorey Park | 37.4638,-77.3394 | Water and restrooms
Four Mile Creek Park | 37.4153,-77.2925 | Trailhead with restrooms, turn back`, 'ob'),
    R('riverside-drive', 'Riverside Drive and Windsor Farms', 'Both sides of the James above the rapids', 'Sunday mornings', 'Riverside Drive is narrow, with short climbs. Busy bridge at Huguenot: use the side path.', 'GRTC Pulse to 5th St', `
Historic Tredegar | 37.5355,-77.4455 | Old ironworks by the river, now a museum
Forest Hill Park | 37.5196,-77.4760 | Lake and stone house
Pony Pasture | 37.5505,-77.5205 | Rapids where the city swims
Huguenot Flatwater | 37.5583,-77.5418 | Boat ramp before the bridge
Agecroft Hall | 37.5525,-77.5060 | English manor moved here in 1926
Carytown | 37.5536,-77.4820 | Color, shops and coffee`),
  ] },
  { id: 'louisville', name: 'Louisville', st: 'KY', hub: 'Big Four Bridge, Waterfront Park', run: [
    R('big-four-bridge', 'Big Four Bridge to the Falls of the Ohio', 'Two states and a fossil bed', 'Sunset on the bridge', 'Open to sun and wind on the Indiana side.', 'Bus to Waterfront Park, or free lots', `
Waterfront Park | 38.2605,-85.7425 | Lawns under the bridges
Big Four Bridge | 38.2660,-85.7385 | Railroad bridge from 1895, for people since 2013
Jeffersonville | 38.2700,-85.7400 | Ice cream on the riverfront
Falls of the Ohio State Park | 38.2755,-85.7635 | Fossils 390 million years old, turn back`, 'ob'),
    R('cherokee-park', 'Cherokee Park and the Highlands', 'Olmsted’s hills and the best street for a snack', 'Mornings, all year', 'Hilly. The scenic loop has a lane without cars.', 'Bus 17 on Bardstown Road', `
Hogan’s Fountain | 38.2394,-85.6965 | Pavilion on the hill
Big Rock | 38.2336,-85.6846 | Boulders in Beargrass Creek
Cave Hill Cemetery | 38.2455,-85.7185 | Muhammad Ali is buried here
Tyler Park | 38.2310,-85.7174 | Stone bridge from 1904`),
    R('old-louisville', 'Old Louisville to Churchill Downs', 'Victorian mansions, then the twin spires', 'Weekday mornings', 'Flat city sidewalks. Avoid race days in May.', 'Bus 4 on 4th Street', `
Central Park | 38.2295,-85.7650 | Park among the mansions
St. James Court | 38.2270,-85.7640 | Fountain and gas lamps
University of Louisville | 38.2145,-85.7590 | Where The Thinker sits
Churchill Downs | 38.2045,-85.7710 | Home of the Kentucky Derby since 1875, turn back`, [0, 1, [38.2240, -85.7592], 2, -3, 2, [38.2240, -85.7592], 1, 0]),
  ], ride: [
    R('parklands', 'The Parklands of Floyds Fork', 'Meadows, barns and long bridges on one smooth path', 'Weekday mornings, April to October', 'Rolling, with a few steep ramps.', 'By car: free lots at Beckley Creek Park', `
Beckley Creek Park | 38.2179,-85.4754 | The Egg Lawn, with water and restrooms
Pope Lick Park | 38.1880,-85.4870 | Below the famous rail trestle
The Strand | 38.1536,-85.5014 | River forest between the parks
Turkey Run Park | 38.1205,-85.5283 | Silo with a view, turn back`, 'ob'),
    R('river-levee', 'Ohio River to Chickasaw Park', 'The downtown wharf, then the Olmsted parks in the west', 'Weekend mornings', 'Factories line one part. Go by day.', 'Bus to Waterfront Park, or free lots', `
Waterfront Park | 38.2605,-85.7425 | Lawns under the bridges
Lannan Park | 38.2738,-85.7850 | Path by the locks
Shawnee Park | 38.2653,-85.8287 | Great lawn over the river
Chickasaw Park | 38.2427,-85.8323 | Quiet ponds, turn back`, 'ob'),
  ] },
  { id: 'oklahoma-city', name: 'Oklahoma City', st: 'OK', hub: 'Scissortail Park', terrain: 'flat', run: [
    R('scissortail-river', 'Scissortail Park and the River', 'New parks, a glowing bridge and the boathouses', 'Sunset, with the bridge lit', 'Wind is the only hill here.', 'Streetcar to Scissortail Park', `
Scissortail Park | 35.4595,-97.5165 | Lake and gardens, from 2019
Skydance Bridge | 35.4560,-97.5170 | 60 m steel bird over the highway
Oklahoma River | 35.4480,-97.5120 | Path on the south bank
Boathouse District | 35.4570,-97.4990 | Olympic training site
Bricktown | 35.4655,-97.5085 | Warehouses and a canal`),
    R('memorial-midtown', 'The Memorial and Midtown', 'The field of empty chairs and the old streets', 'Early or at dusk, when the chairs are lit', 'City sidewalks, with lights.', 'Streetcar to Scissortail Park', `
Myriad Botanical Gardens | 35.4655,-97.5180 | Glass tube with a jungle inside
Oklahoma City National Memorial | 35.4731,-97.5170 | 168 chairs for the victims of 1995
Heritage Hills | 35.4850,-97.5190 | Mansions from the oil days
Oklahoma State Capitol | 35.4922,-97.5033 | Capitol with an oil well on its lawn`),
    R('lake-hefner', 'Lake Hefner', 'Over the dam to the quiet west shore', 'Sunset, from the lighthouse', 'Wind decides the pace. No shade.', 'By car: free lots at East Wharf', `
Lake Hefner Lighthouse | 35.5652,-97.5787 | Small lighthouse by the restaurants
Lake Hefner dam | 35.5828,-97.5930 | Long straight on top of the dam
West shore | 35.5621,-97.6171 | Quiet bays and the best sunrise, turn back`, [0, 1, [35.5824, -97.6031], [35.5803, -97.6121], [35.5740, -97.6159], -2, [35.5740, -97.6159], [35.5803, -97.6121], [35.5824, -97.6031], 1, 0]),
  ], ride: [
    R('hefner-overholser', 'Two Lakes and Route 66', 'Around Lake Hefner, then to Lake Overholser', 'Calm mornings', 'Very windy most afternoons. Some street crossings between the lakes.', 'By car: free lots at East Wharf', `
Lake Hefner Lighthouse | 35.5652,-97.5787 | Small lighthouse by the restaurants
Lake Hefner dam | 35.5828,-97.5930 | Long straight on top of the dam
Lake Overholser Bridge | 35.5140,-97.6660 | Route 66 crossed here from 1925
Stars and Stripes Park | 35.5480,-97.5818 | Grass and kites on the south shore`, [0, 1, [35.5794, -97.6114], [35.5711, -97.6179], [35.5522, -97.6218], [35.5510, -97.6383], -2, [35.5510, -97.6383], [35.5522, -97.6218], 3, 0]),
    R('oklahoma-river', 'Oklahoma River Trails', 'Both banks of the river, without a car', 'Early on calm days', 'No shade or water for most of the way.', 'Streetcar to Bricktown', `
Boathouse District | 35.4570,-97.4990 | Olympic training site
Wiley Post Park | 35.4460,-97.5188 | Named after the pilot who circled the world alone
Oklahoma River west | 35.4500,-97.6000 | Cross to the other bank
Wheeler Ferris Wheel | 35.4526,-97.5316 | The old wheel from the Santa Monica Pier`),
  ] },
];
